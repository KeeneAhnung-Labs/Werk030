---
name: factory-qa
description: >-
  Tester lane of the factory-board pipeline and a standalone browser bug-bash. As the Tester it
  proves a PR's acceptance criteria with one observable test per AC, runs a test-gap check and the
  pr-security-review pass on every PR, commits screenshot evidence, and passes the card to Review
  or bounces it to Build. Standalone, it crawls routes from `docs/factory-qa/queue.md` with
  Playwright, grows an `e2e/paths/` regression suite, and files fix-ready `source:qa` issues with
  screenshots, logs and HARs. Regression tests go at the layer the defect lives (unit or
  integration in Vitest, e2e only when the browser broke). Use whenever a PR or card needs testing
  or QA evidence, or the user says "factory-qa", "/factory-qa", "QA review", "QA this PR",
  "bug bash", "crawl the app", "verify and fix", or "grow the e2e suite".
---

**For a board worker, before writes or worktree creation:** follow [skill readiness](../factory-board/references/skills-readiness.md).
Resolve this lane for the actual host, load the report's files/fallbacks, halt
on missing requirements and recheck each conditional helper before use.

# factory-qa — Tester lane and BFS route-crawler that builds the spec suite

Two modes:

- **factory-board Tester** (the normal path: `FACTORY_RUN=1`, the invocation says "factory-board
  run", or you are handed a finished diff) → read [board-tester.md](references/board-tester.md)
  and follow it. The route-crawl loop below does not apply.
- **Standalone `/factory-qa`** → the BFS route-crawl loop in the rest of this file.

## References — read each when its moment comes

| File | Read when |
|---|---|
| [board-tester.md](references/board-tester.md) | Running as the factory-board Tester: lifecycle, Test-gap check, Security pass, evidence format |
| [iteration-preamble.md](references/iteration-preamble.md) | Launching an iteration worker: it is the worker's prompt, verbatim |
| [spec-contract.md](references/spec-contract.md) | Writing or judging a spec: hard assertions, non-blank guards, forensics |
| [filing-bugs.md](references/filing-bugs.md) | Filing or triaging a finding: title, labels, body, guardrails, dedupe |
| [fix-flow.md](references/fix-flow.md) | A worker attempts a fix: fix branch, PR, reviewers, auto-merge gate |
| [ux-review-brief.md](references/ux-review-brief.md) | A cell goes green: the vision sub-agent's prompt |
| [iteration-report.md](references/iteration-report.md) | Writing `iteration-N.md` and the close-out commit |
| [project-verifier.md](references/project-verifier.md) | The repo has `.agents/skills/verify-<app>/`, or onboard creates one |
| [runtime-verification.md](references/runtime-verification.md) | The issue asks for performance or memory evidence |

## Auth bootstrap — auto-discover, never ask

Before iter 1, resolve a test login. **Never ask the user; discover or create.** Order:

1. **Cached creds** at `.claude/settings.local.json` `.e2e.user` / `.e2e.pass` — use them as-is.
2. **Env-file fallback** — read in order: `.env.production.local`, `.env.local`, `.env`. Pull `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`. If both present, auto-create `e2e-test@<owner-domain>` (owner from `git config user.email` domain, fallback `example.com`) via:
   ```bash
   curl -sS -X POST "$SUPABASE_URL/auth/v1/admin/users" \
     -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
     -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
     -H "Content-Type: application/json" \
     -d "{\"email\":\"$E2E_USER\",\"password\":\"$E2E_PASS\",\"email_confirm\":true,\"user_metadata\":{\"role\":\"e2e-test\",\"created_by\":\"factory-qa-bootstrap\"}}"
   ```
   Generate a 24-char random password (`openssl rand -base64 24 | tr -d '/+=' | cut -c1-24`). Save to `.claude/settings.local.json` `.e2e` so the next run skips bootstrap. Verify by logging in (`POST /auth/v1/token?grant_type=password` returns access_token).
3. **Unauth-only fallback** — if neither cached creds nor env-file admin key exist, log "no admin key — restricting to public routes" and proceed with `/login`, `/signup`, `/forgot-password` only. Do NOT halt.

The bootstrap is **non-interactive**. If the curl returns an existing-user error (`User already registered`), reset the password via the same admin endpoint and continue. Save creds either way.

## QA loop state board — GitHub Project as the state store

State for the QA↔Build loop lives in a GitHub Project named **`Factory QA`** (auto-discovered by title at the user/org level). It has six Status columns:

| Column   | Meaning                                              |
|----------|------------------------------------------------------|
| Queue    | Work the next iteration will pick up                 |
| Testing  | Feature currently being explored or verified         |
| Done     | Spec passing, no action needed                       |
| Bug      | Failing spec; Factory Build picks these up next        |
| Flaky    | Only passes on retry; quarantine + investigate       |
| Skip     | Out of scope; documented and parked                  |

This board is the durable, machine-readable state for the loop. `docs/factory-qa/queue.md` remains the BFS route seed and audit log, but **all actionable findings land on the project board** so the build lane can pick them up without parsing markdown.

### Project resolution

Resolution order (used by `scripts/factory-qa-file-bug.sh` and the orchestrator):

1. If `FACTORY_QA_PROJECT_TITLE` is set, query `gh project list --owner $FACTORY_QA_PROJECT_OWNER --format json` and pick the project whose title matches (case-insensitive).
2. Otherwise default to title `Factory QA`.
3. Owner defaults to `$(gh repo view --json owner -q .owner.login)` or `FACTORY_QA_PROJECT_OWNER` if set.

If no matching project exists, the loop halts with a one-line error and instructs the operator to create one. Do not silently fall back to the repo's primary project — column semantics differ.

### Filing semantics

When the worker finds a red spec, it calls `scripts/factory-qa-file-bug.sh`. The script:

- Creates the issue with `source:qa` label and full evidence body.
- Adds the issue to the resolved **Factory QA** project.
- Sets the Status field to `Bug` (override with `FACTORY_QA_TARGET_OPTION_NAME`).

A `Flaky` retry-only finding goes to `Flaky`; out-of-scope routes go to `Skip`. The same issue may also live on a repo-level project for normal triage — Status on the QA project is the loop state; status elsewhere is independent.

## Algorithm overview

You are the orchestrator. Your job: drive a BFS crawl of the target app
that **builds `e2e/paths/` into a comprehensive Playwright suite** while
fixing any bugs it stumbles on. Each iteration is a fresh worker — a sub-agent you launch in this
session with the Agent tool — that does ONE iter and exits. There is no
worktree: the worker commits directly to the active branch (default `main`).
This pack ships no headless dispatcher for this loop.

## Autonomous mode — NO AskUserQuestion mid-loop

`/factory-qa` is invoked by an operator who walks away (often overnight). The loop must run end-to-end without the
orchestrator pausing on `AskUserQuestion`.

**Decide-and-proceed, don't ask, on these classes of issue:**

- Harness script bugs (parser errors, broken xargs, missing
  `chmod +x`, stale lock files). Fix locally, commit as `🐛 [fix] factory-qa: <what>`
  (writing-standard.md § 1), then continue.
- Missing env auto-loads, leftover MCP zombies, log-dir creation.
- Lint / formatting nits introduced by the worker that block its own commit.
- Choosing between equivalent dispatch modes (sequential vs sequential —
  parallel is unsafe, never picked).

**Still halt on these (real forks):**

- Critical-path HUMAN GATE (worker status 4) — production money flow
  red >2 iters. Mandatory halt per skill contract.
- Worker status 2 / 3 with an error that isn't a script bug
  (e.g. Anthropic API down, a production 503, auth credential rejected).
- Working tree dirty with changes the orchestrator didn't make (could be
  user's in-flight work).
- Anything that would delete or rewrite history (`git reset --hard`,
  force-push, branch deletion).

**Status updates instead of questions:** when you make an autonomous fix,
report it in the next status message — what was broken, what you committed
(with SHA), and a one-line revert path, in the session output.

After this loop has run for a while, `e2e/paths/` is the deliverable. CI runs
`npm run test:e2e` on every PR. **No AI involvement in steady-state
regression.** AI is only needed to extend the suite when new pages ship.

```
                AI loop (build phase)            CI (steady state)
               ─────────────────────             ──────────────────
/factory-qa      →  e2e/paths/    →    npm run test:e2e on PR
(drains queue.md,        grows toward         catches regressions
 fixes bugs)             comprehensive        without any AI tokens
```

**This skill is INDEPENDENT of `/factory-build`.** They share no state.
`factory-build` executes new sessions from the GitHub Project board (forward
progress); `factory-qa` hardens what already ships by exhaustively
walking the route tree.

## The queue is the curation surface

`docs/factory-qa/queue.md` is a markdown checklist the loop reads from
and writes to. Four states per line:

- `[ ]` queued — will be popped next
- `[x]` green spec exists (links to the spec file + iter discovered)
- `[!]` skipped permanently (with reason)
- `[b]` bug found here, children NOT pushed; will be re-tried after fix
- `[?]` flaky — passed on retry, not a bug yet (see flaky policy below)

The queue is **append-only at the back** during normal exploration. The user
can hand-edit it to reorder (turn BFS into DFS for one branch, push something
to the front, etc.). The skill respects whatever the user wrote.

The seed is `client/src/routes.ts` — every static route becomes a `[ ]`
entry under "Level 0".

## Findings land in clear GitHub Issues, NOT in markdown

Every `[b]` cell and every real regression red is filed with `scripts/factory-qa-file-bug.sh`
as a `source:qa` issue on the Factory QA board, so the build lane can pick it up without parsing
markdown. Title format, labels, priority, body sections, guardrails and dedupe live in
[filing-bugs.md](references/filing-bugs.md); read it before filing or triaging a finding.

## What counts as "green" — non-blank guards + forensics

A 200 response with a blank body is a bug, not a green test. Every spec under `e2e/paths/` fails
on console errors, uncaught page errors, 5xx responses, 401/403 on auth-required pages, or a page
that is blank for its type (`docs/factory-qa/page-types.md` "Non-blank guard" column). If any of
those fire → cell is `[b]` → bug filed. `e2e/lib/report-fixture.ts` captures screenshots, console
and page errors, HAR, network summary and Sentry events; disk writes are gated behind
`FACTORY_QA_FORENSICS=1`, so set it in every worker's environment. Exact assertions and artifact
paths: [spec-contract.md](references/spec-contract.md).

## Algorithm

### 1. Determine iteration count
- If user provides arg (e.g. `/factory-qa 5`), use that count.
- If `--resume`, start at `max(existing iteration-*.md) + 1`.
- Default: **10 iterations, sequential**. (Concurrency is unsafe — workers
  share `queue.md`. To run parallel work, branch and run a second
  orchestrator.)

Report once: `🐛 Factory QA starting — N iterations`.

### 2. For each iteration N (sequential)

**2a. Pre-flight**
- `next_n = max(existing iteration-*.md numbers in docs/factory-qa/iter/) + 1`. If none exist, start at 1.
- Confirm working tree is clean (`git status` has no staged/unstaged tracked
  changes — untracked files are OK). If dirty → halt and notify.
- Verify `docs/factory-qa/queue.md` exists. If not, refuse to dispatch
  and report — the queue is hand-seeded once via this skill's setup
  (or already by the commit that introduced the skill).

**2b. Launch the iteration worker**

Launch one sub-agent (Agent tool) in the repo root, no worktree, with
prompt = `references/iteration-preamble.md` + a per-iteration footer (iter
num, base SHA, mandatory final-commit format) and `FACTORY_QA_FORENSICS=1`.
When it returns, classify the iteration:
- `0` iter complete — a `🧪 [test] factory-qa: iter N` commit is on the current branch.
- `2` worker failed — it errored and left no done or WIP marker.
- `3` no done-commit — it finished but no `🧪 [test] factory-qa: iter N` commit exists.
- `4` HUMAN GATE — its output contains `HUMAN GATE TRIPPED:`.
- `5` WIP-CHECKPOINT — it hit its budget mid-fix and left a `🚧 [wip] factory-qa:` commit;
  the next iter picks it up.

Report: `🔍 Iter N launched`.

**2c. Wait, then advance**

On status 0:
- Read the close-out commit subject to extract `(X bugs, Y items)`.
- Report: `✅ Iter N done — X bugs, Y items processed`.
- Loop to next iteration.

On status 2 / 3 / 4 / 5:
- Report the worker's last output (its final 50 lines).
- Halt the loop (unless `--continue-on-error` was passed).
- Exit 4 (HUMAN GATE) is mandatory halt regardless — see "critical paths"
  below.
- Exit 5 (WIP) is **not** halt; the next iter's regression phase finds the
  red spec and finishes the fix. Continue.

### 3. Termination check (after every iter)

Stop when **any** of:

- Queue has no `[ ]` items left — natural completion.
- User-supplied iteration count `N` is reached (the `N` in `/factory-qa N`).
- A halt gate fires (HUMAN GATE, dirty tree, worker status 2/3/4).
- User interrupts.

**Notification trigger (NOT a stop):** after 3 consecutive iters with zero
bugs found, report a summary like *"diminishing returns: 3 iters, 0
bugs, N items still in queue — continuing"*. The loop continues until the
queue actually drains (or `N` is reached). The user can interrupt manually
if they accept the diminishing returns.

Rationale: zero bugs in recent iters does not prove the unexplored remainder
of the queue is clean. The only way to know is to keep going. The previous
"3 zero-bug iters" auto-halt was budget pragmatism dressed up as completeness.

Coverage % is reported every iter as a progress indicator, never a gate.

### 4. Final report

After termination (or on halt):
- Aggregate: total iters, items moved from `[ ]` → `[x]` / `[b]` / `[!]`,
  total bugs found, total fixed, queue size now.
- Report a summary linking to all `docs/factory-qa/iter/iteration-*.md`
  and the current `docs/factory-qa/report/QA-REPORT.md`.

## One iteration, in plain English

The worker (per iter N) runs three phases:

**Phase 1 — Regression.** `npx playwright test e2e/paths/` against
everything. Any red spec? Apply the retry policy (re-run once in isolation).
Real reds get filed as bugs in `iteration-N.md`, fixed via TDD, re-run until
green. This is the "verify what we already have" step.

**Phase 2 — Explore.** Until the budget is hit (default: 5 cells popped
OR 30 min wall-clock):
1. Pop the top `[ ]` item from `queue.md`.
2. Classify via the URL-pattern heuristic in `docs/factory-qa/page-types.md`.
3. Write a spec at `e2e/paths/<slug>.spec.ts` using the test recipe for that type.
4. Run it.
   - **Green** → mark `[x]`. Walk the rendered page; push newly-discovered
     children (links / buttons / dialogs / tabs — see preamble for the
     verbatim "what counts as a child" rule) to the back of the queue. Cap
     children pushed per page at **10**.
   - **Red** → file the bug to `iteration-N.md`. **Mark `[b]`. Do NOT push
     children.** Try to fix via TDD if budget allows; otherwise leave for
     next iter. After fix, re-mark `[ ]` so a future iter expands the
     subtree.

**Phase 3 — Report.** Write `docs/factory-qa/iter/iteration-N.md` (bugs
found, items processed, queue size before/after, coverage snapshot). Run
`npm run qa:report:render`. Commit:
`🧪 [test] factory-qa: iter N (X bugs, Y items, Z PRs opened)` (writing-standard.md § 1).

## The bug-handling rule (non-blocking)

> When a spec goes red, the worker logs the bug, marks the item `[b]`, **stops
> expanding into that subtree**, and continues with the rest of the iter's
> batch. Other siblings in the queue still get tested.

A bug on `/customers/:id` shouldn't block exploration of `/orders` or
`/dashboard`. Maximum coverage per iter; one bug never halts the loop.

Fix can happen:
- **Same iter** — if budget allows, the worker runs TDD on the bug after
  the explore phase.
- **Next iter** — if budget exhausted, the bug sits in `iteration-N.md` and
  Phase 1 of iter N+1 finds the red spec and finishes the fix.
- **Manually by human** — fix it whenever; the loop picks it up on the next
  regression pass.

After fix, the `[b]` item gets re-marked `[ ]` and a future iter processes
it (and pushes its children).

## Page-type taxonomy

Classification gives the worker a test recipe per kind of place. See
`docs/factory-qa/page-types.md` for the canonical list:

```
list-page       form-page       settings-page
detail-page     dashboard-page  modal/drawer
public-page     import-flow     wizard
                                settings-tab
```

Classification order: URL-pattern heuristic first (cheap default) → AI
override if the heuristic looks wrong → hand-curated override in
`page-types.md` if the user wants to lock something in.

## Critical paths (HUMAN GATE)

`docs/factory-qa/critical-paths.md` is a hand-curated list of
money-flow specs that MUST always be green (login, create order, take
payment, run cutoff snapshot, send driver email). The user maintains it;
the skill never auto-edits it.

If any critical-path spec has been red for **>2 consecutive iters**, the
the iteration ends with status **4 (HUMAN GATE)**. The loop halts. A human investigates.
This protects production-critical flows from being silently broken by
in-flight queue items.

## Multi-step user journeys — `docs/factory-qa/flows.md`

`critical-paths.md` is the *money-flow guard* (login, checkout, payment) —
small, hand-curated, mandatory human gate if red >2 iters. It is **not** a
coverage layer.

`docs/factory-qa/flows.md` is a separate, broader hand-curated list of
*multi-step user journeys* the BFS crawler doesn't reliably exercise on its
own. Examples:

- create user → set role → user logs in → sees their assigned region
- import CSV → review preview → confirm import → verify rows in `/orders`
- create order → assign driver → driver email mock fires → order moves to dispatched

Each entry in `flows.md` is one line per flow with a slug. The worker
generates or updates `e2e/flows/<slug>.spec.ts` for each entry. Specs in
`e2e/flows/` run alongside `e2e/paths/` in Phase 1 regression — same fixture,
same forensics, same `[b]` rules apply. They are **not** pushed via BFS
expansion; they exist as hand-curated chains.

Flows take precedence over individual route specs when both exist for the
same endpoint — a green `e2e/paths/orders.spec.ts` doesn't override a red
`e2e/flows/create-order-end-to-end.spec.ts`.

The user maintains `flows.md`; the skill never auto-edits it. To add a new
flow, the user hand-edits the file; the next iter's Phase 1 picks up the
new slug and generates the spec from a flow recipe.

### `flows.md` template (the worker creates this on first encounter if missing)

```markdown
# factory-qa multi-step user journeys

One line per flow. Format: `- slug — short description (route1 → route2 → ...)`

The worker generates / updates `e2e/flows/<slug>.spec.ts` per entry.
These run in Phase 1 regression alongside `e2e/paths/`.

## Flows

- onboard-user — create user, set role, user logs in, sees their region
  (/admin/users/new → /login → /dashboard)
- import-csv-end-to-end — import CSV, review preview, confirm, verify rows
  (/imports → /imports/preview → /orders)
```

## Skill dependencies

The worker (per `references/iteration-preamble.md`) must load and follow:

- `mattpocock-skills:ask-matt` (router — when the right flow is unclear)
- `mattpocock-skills:tdd` (the discipline layer — seams, red-green, assertion
  anti-patterns; does not change with the kind of test)
- `mattpocock-skills:diagnosing-bugs`
- `verification-before-completion` (no Matt Pocock equivalent — kept as-is)
- `pr-security-review` — the security pass on every PR (bundled with the pack)
- `factory-rules` on every PR, and `factory-copy-review` when the diff changes text a user sees (Tester lane)
- `testing-strategy` — coverage judgment per component type, and what to skip.
  Consult it for *what is worth testing*; it does not pick the layer. The
  localisation ladder in `references/iteration-preamble.md` picks the layer.
- `vitest` — mechanics for unit and integration tests in a TS/JS repo. 19
  references (`core-expect`, `features-mocking`, `features-coverage`,
  `core-hooks`, `advanced-vi`).
- `playwright-best-practices` — when writing or refactoring a spec. Reference
  its `core/locators.md` (data-testid first, `getByRole` fallback),
  `core/fixtures-hooks.md` (custom fixtures for auth, pre-test seeding, teardown),
  `core/test-data.md` (test data factories), and `core/page-object-model.md` (POM for
  reusable interactions). Keep specs reusable as the suite grows.

## Coexistence with `/factory-build`

`factory-qa-file-bug.sh` files bugs into the **Factory QA** project's `Bug` column. This is a separate board from `/factory-build`'s standalone feature queue (`BUILD_LOOP_PROJECT`), so the two skills can run concurrently without column races:

- **Standalone `/factory-build`** keeps reading `Ready` from its configured feature project. Untouched by `/factory-qa`.
- **`Bug` cards reach a builder** when someone moves them to `Ready`, or when `/factory-build` runs with `BUILD_LOOP_SOURCE_COLUMN=Bug` against this board. Builds go to `QA` as PRs; nothing moves to `Done` without the Reviewer's merge gate.

If you intentionally want a single board for both lanes, set `BUILD_LOOP_PROJECT=$FACTORY_QA_PROJECT_NUMBER` and `BUILD_LOOP_SOURCE_COLUMN=Bug`. Don't do this by accident — the column semantics differ.

## Test target & safety rails

The default target is the app target configured by `BASE_URL`. Treat production URLs as production and prefer preview/staging for mutating flows.

Safety rails (enforced by the iteration preamble):
- Test user: configure via app env, for example `QA_BOT_EMAIL` / `QA_BOT_PASSWORD`.
- All written test data is prefixed `[TEST] ` so it's greppable.
- Sentry tag `source=factory-qa` on errors.
- DB resets DISABLED (`RESET_DB=false`) — would wipe prod.
- Email sending mocked via `RESEND_API_KEY=mock_<anything>`. **Required:** run against a staging deploy (`NODE_ENV=staging`, `EMAIL_DRY_RUN=1`) — not prod. If no staging URL is configured, halt with `STATUS: halt (no-staging-env)`.
- Override the target via `BASE_URL=…` in the worker's environment.

## Files involved

```
.claude/skills/factory-qa/
├─ SKILL.md                            ← orchestrator instructions (this file)
└─ references/                         ← see "References" at the top

scripts/factory-qa-file-bug.sh           ← files a red spec onto the QA board (installed to .claude/bin/)

docs/factory-qa/
├─ README.md                           ← operator's guide
├─ HANDOFF.md                          ← context handoff
├─ queue.md                            ← THE queue (loop reads/writes)
├─ page-types.md                       ← taxonomy + per-page overrides
├─ critical-paths.md                   ← hand-curated money-flow guard
└─ iter/
   ├─ iteration-1.md                   ← per-iter bug log + report
   └─ ...

e2e/paths/                             ← THE deliverable (one spec per place)

docs/factory-qa/report/
└─ QA-REPORT.md                        ← regenerated every iter (existing)
```

## Recovery / re-entry

- Default: starts a new batch numbered after the last `iteration-*.md`
  (e.g. if iters 1-5 exist, the next batch starts at 6).
- `--resume`: only run iters whose number is greater than `max(existing)`.
- A leftover `🚧 [wip] factory-qa:` commit on the current branch (from a status-5 iteration)
  is OK — the next iter's regression phase finds the red spec and finishes
  the fix.

## Stop conditions

See "Termination check" above: queue empty, `N` reached, worker status 2 / 3 / 4, or user
interrupt. Three zero-bug iters only trigger a "diminishing returns" report.

## Invocation patterns

- `/factory-qa` → 10 iters, sequential, default budget
- `/factory-qa 5` → 5 iters
- `/factory-qa --resume` → continue from `max(existing) + 1`
- `/factory-qa --continue-on-error` → don't halt on a single iter failure

## factory-board integration

When invoked by factory-board (env `FACTORY_RUN=1` or invocation contains "factory-board run"),
read [board-tester.md](references/board-tester.md) and follow it. It holds the Tester
lifecycles, the Test-gap check (after build), the Security pass (every PR), the Rules and copy pass and the
issue-comment evidence format.

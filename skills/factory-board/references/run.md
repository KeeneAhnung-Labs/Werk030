# factory-board run — full contract

**Scope:** the lane lifecycles (Builder, Tester, Reviewer) that both backends use, and the legacy `claude-p` runner (`worker_backend: "claude-p"`). The default in-session wave loop is in `run-workflow.md`.

The contract is split in three: this file (dispatch, routing, PR template, comments, ticks, worker contract), [run-lanes.md](run-lanes.md) (per-card lane lifecycles) and [run-halts.md](run-halts.md) (halt gates, rebase pass, known issues).

**Where the legacy runner runs:** headless. Spawned as a `nohup`-backgrounded process; the current Claude session exits immediately after dispatch. The runner script (`scripts/factory-run.sh`) is a pure shell while-loop that dispatches one `claude -p` worker per lane and never holds Claude session state. Each `claude -p` worker is its own short-lived headless context — load this file at the start of every lane.

**Contents:** Required GitHub reads can pause a run · Orchestrator delegation contract ·
Intro shown when run starts · Optional post-run learning · Preconditions · Lanes and label routing ·
Dispatch allocation model — one worker per lane, not per backlog ·
Branch + PR model — one branch, one PR per issue · PR description template ·
PR review-comment threads — prefix + resolution protocol · Lane lifecycles · Commenting cadence ·
Per-tick logic · Worker contract · Halt gates · Done conditions · Run manifest ·
Notification cadence · Worker rate-limit etiquette · Worker self-check · Known issues

## Required GitHub reads can pause a run

Use `.claude/bin/factory-github-read.py` for required API evidence. It retries
one failed read at most twice (three total attempts); invalid queries or missing
authority halt immediately. Exit **79** means stop dispatch and pause the current
run. Never substitute an empty board, OPEN issue, full quota, or empty diff.
Check the helper's `--check` before each write, migration, or merge. Preserve
worktrees, claims, card/approval state, and the shared local halt record. Report
the reason locally when GitHub cannot accept a comment. Do not blindly retry a
mutation: a lost response may conceal a successful write. Confirm its remote
outcome once service is available before resuming. Recovery and workflow
checkpoint limitations: [run-workflow.md](run-workflow.md#required-github-evidence-and-a-paused-run).

## Orchestrator delegation contract (NON-NEGOTIABLE)

**Factory board is an autonomous trader. The interactive Claude session that invokes `factory-board run` is an orchestrator, NOT a worker.** Its only jobs are:

1. Verify preconditions (see table below).
2. Spawn the headless `nohup ./scripts/factory-run.sh <slug> &` runner.
3. Report runner PID + log path back to the user.
4. Exit.

The orchestrator MUST NOT:

- Build, test, review, or fix issues itself. All product work is delegated to `claude -p` workers via `dispatch_lane`.
- Patch the dispatcher script or skill files unless the user explicitly asked for that change. Drift fixes belong in a follow-up issue, not a side-edit during a run dispatch.
- Wait for workers to finish. Workers run in their own contexts and write evidence back to the issue + PR. The orchestrator's output to the user is the dispatch confirmation, not the run result.
- Hold context for multi-card progress. Workers own the state machine via the GitHub Project board + assignee mutex + inflight lock files.

If a problem surfaces during the run (bug in the dispatcher, missing skill, stuck card), the orchestrator should: (a) capture the symptom, (b) tell the user what they observed, (c) wait for explicit approval before touching anything. **Do not silently expand the task into "fix the dispatcher while you're at it" — that's the orchestrator becoming a worker.**

When the user asks for diagnostics or a fix, prefer dispatching a focused `claude -p` worker (or named subagent) over doing the work in the orchestrator session, so the orchestrator's context stays small and the work stays inspectable in its own log.

## Intro shown when run starts

```
🤖 factory-board run
─────────────────────────────────────────────────────────
Purpose: the autonomous loop. Drains your GitHub Project board.

Progress: ✅ onboard  →  ✅ lint  →  🤖 run (you are here)
─────────────────────────────────────────────────────────
```

## Optional post-run learning

The installed-skill adapter is described in [`calibration.md`](calibration.md).
It runs after verified selected work finishes, never within a product lane.
An unsupervised legacy runner cannot invoke a skill merely because it exits 0:
it reports calibration skipped/unavailable. A supervising host may prepare the
bounded receipt and delegate the external skill after normal final reconciliation.

## Preconditions (verified before any worker dispatches)

| Check | Action on fail |
|---|---|
| Usable verification commands | Run `python3 .claude/bin/factory-verification-ready.py --config <config>`. Exit 9 halts setup before dispatch: configure the owning project's checks, then restart explicitly. |
| Active config exists | Halt: "Run `factory-board onboard` first." |
| Project + required columns exist | Halt: "Project / columns missing. Run `factory-board onboard` to repair." |
| `gh auth` valid with required scopes | Halt: "Re-auth: `gh auth refresh -s project,read:project,repo`." |
| `pre-flight.md` all items `[✓]` | Halt: "Pre-flight incomplete — fix these: [list]." |
| No issues missing ACs in active columns | Halt: "N issues need clarification. Run `factory-board lint`." |
| Clean git working tree on base branch | Halt: "Working tree dirty. Stash or commit before running." |
| Legacy worktrees | If `.worktrees/issue-*` exists, halt before dispatch. Stop its worker, inspect/preserve edits, then `git worktree move` it to the matching `.claude/worktrees/` path. Never delete it as part of an upgrade. |
| Stale worktree scan | Scan only `.claude/worktrees/issue-<N>` and `issue-<N>-build/qa/review`. If its named branch is gone, use `git worktree remove` without force. Keep detached, dirty, locked, unregistered, or unrelated folders; log failures for inspection. A missing board label alone is not permission to delete work. |
| Production-merge guard | If `base_branch == "main"` AND `human_approves_merge == false` AND `merge_policy.default != "human"` AND `merge_policy.allow_auto_on_production != true` AND production-detection signals fire (see onboard → base branch), halt with: `🛡 Refusing to start: would auto-merge to production main. Set merge_policy.default: "human", switch base_branch to staging, or re-run factory-board onboard to opt in explicitly.` |
| Orphan-worker scan (added 2026-05-22 after #381 worker storm) | `pgrep -f 'claude -p .*factory-board run'` must return zero. If any factory-board worker is already alive from a prior crashed run, halt with: `🛑 ${N} factory-board workers already running. Stop them first: pkill -f 'claude -p .*factory-board run'`. The dispatcher must never run while orphan workers exist — they will collide on assignee claims and produce duplicate PRs. |
| Database reach | Run every `migrations.checks[env]` for an env in `allowed_envs` (read-only, e.g. `supabase migration list --db-url …`). On failure halt with its error: "Migrate URL for <env> does not connect — fix it before a wave builds work the gate cannot land." |
| GraphQL rate-limit guard | Before each tick, `factory_gh_guard_check` (factory-gh-guard.sh — it reads GraphQL's own `rateLimit`, because `gh api rate_limit` misreports the GraphQL bucket). If GraphQL remaining < 200, sleep until reset. Prevents the runner from dying mid-loop when the user has burned quota in another tool. |

## Lanes and label routing

One board shape (v3.0.0): Backlog · Ready · Building · QA · Review · Blocked · Done. A card's
label picks its path — three labels, no per-board variant:

| Label | Path | Why |
|---|---|---|
| `feature` | Ready → Building → QA → Review → Done | new behaviour: build, test, review |
| `bug` | Ready → Building → QA → Review → Done | a fix: same lanes |
| `qa` | Ready → QA → Review → Done | test what already exists; skips Building |
| none | as `feature` | the classifier adds `feature` or `bug`; it never adds `qa` |

`factory-wave-plan.sh` puts `lane` (`build` / `qa` / `review`) and `labels` on every picked
card; `factory-wave.js` sends a `qa` card from Ready straight to the Tester. The legacy runner
reads the label of the top Ready card the same way (`card_lane`).

```
Builder:   Ready → Building → QA
           worker   = factory-build skill
           worktree = .claude/worktrees/issue-<N>-build/
           branch   = issue-<N>-<slug>  (created here, persists across lanes)

Tester:    QA → Review            (a `qa` card: Ready → QA → Review)
           worker   = factory-qa skill (issue-scoped mode)
           worktree = .claude/worktrees/issue-<N>-qa/
           branch   = same issue-<N>-<slug>  (a `qa` card: the Tester creates it)

Reviewer:  Review → Done
           worker   = factory-review skill
           worktree = .claude/worktrees/issue-<N>-review/
           branch   = same issue-<N>-<slug>  (squash-merged on approval)
```

**`qa` cards.** The Tester moves the card Ready → QA itself, creates `issue-<N>-<slug>` from the
base branch, and tests what is already there against the ACs. Tests it writes are committed to
that branch; a PR opens only when there is something to merge (tests, evidence). A failure it
cannot fix with tests alone is filed as a `bug` card (`factory-qa-file-bug.sh`) and named in the
handoff — the `qa` card still moves on to Review with the findings. The Reviewer reviews the QA
report and any test diff.

A live site with no repo is not a board. `/factory-qa <url>` tests it on its own.

## Dispatch allocation model — one worker per lane, not per backlog

`factory-board run` allocates headless Claude capacity by **lane**, not by how many cards are stacked in one column.

- **Max concurrency:** 3 workers total — at most one Builder, one Tester, and one Reviewer at the same time.
- **Never dispatch multiple workers from the same column just because that column has a backlog.** If all cards are in `Ready`, the runner dispatches exactly one worker for the top card — a Builder, or a Tester when the card is labelled `qa` — until it exits.
- **Mixed-column example:** if `Ready`, `QA`, and `Review` each contain cards and all lanes are idle, the runner dispatches three workers: one Builder from `Ready`, one Tester from `QA`, and one Reviewer from `Review`.
- **Downstream-first priority:** when multiple lanes are available, dispatch Review before QA before Ready/Build, so finished work gets closed before new build work starts.
- **Lane idle gate:** a lane is eligible only when its prior worker process has exited. The runner must track lane PIDs or an equivalent lane lease; GitHub issue assignees are per-card mutexes, not lane-capacity controls.

This means a board with 30 cards in `Ready` and zero elsewhere does **not** start 3 Builder sessions. It starts one Builder. As that Builder moves its card to `QA` and exits, the next tick can start one new Builder for the next `Ready` card and one Tester for the first `QA` card, because those are different lanes.

## Branch + PR model — one branch, one PR per issue

Format: **`issue-<N>-<kebab-title>`** (no lane prefix).

Example: `issue-42-add-chat-streaming`.

There is **exactly one branch per issue** and **exactly one PR per issue**. All three lanes work on the same branch in their own worktrees:

- Builder creates the branch off `config.base_branch`, writes code, commits + pushes, opens a **draft PR**.
- Tester checks out the same branch in a fresh worktree, adds tests, commits to the same branch, pushes.
- Reviewer is the **only lane that merges**. On approval: squash-merges PR into `base_branch`, deletes the branch.
- If `config.merge_policy` says a human merges (`default: "human"`, or a money / auth / schema / infra / dependencies / guards / tests / size hit), the merge gate exits 7 and the Reviewer parks the card in Blocked for a human click instead.

## PR description template

Format: `writing-standard.md` § 2. Title = the commit subject format
(`✨ [feat] chat: stream replies`). The body is marker blocks; each lane rewrites only its own
with `.claude/bin/factory-pr-body.sh --pr <P> --block <name> --expect-head <sha>
(--body-file | --append-file) <md>`. The script refuses (exit 6) when the PR head moved since you
read it — re-read, then redo the edit. Builder opens the PR with every block filled
(`factory-pr-body.sh --skeleton` prints the empty markers).

| Block | Builder | Tester | Reviewer |
|---|---|---|---|
| `status` (alert card) | writes | rewrites on exit | rewrites on exit |
| `problem` (lettered steps under Where, screenshot embedded) | writes from the ticket's Context | — | — |
| `solution` (plain bullets, `Docs:` bullets last) | writes, updates on rebuild | — | — |
| `ac` (checklist + one proof line each) | writes all unchecked | ticks with proof, or leaves unchecked with the reason | unticks one it disproved |
| `history` (Lane · Done · Time · Details) | appends a row | appends a row | appends a row |
| `visual` (Before \| After, UI only) | — | writes | — |
| `risk` (🟢/🟡/🔴 + one line, Door, Blast radius) | writes | — | adjusts |
| `redcheck` (only when merged with a failing check) | — | — | writes |

```markdown
<!-- factory:status -->
> [!NOTE]
> ⏳ In QA · round 1 · ✅ 0/2 AC · Closes #<N> · head `<sha>`
<!-- /factory:status -->

<!-- factory:problem -->
## Problem
- **Where:** <page>, `<route>`
  - a. <step>
  - b. <step>
- **Who:** <who sees it>
- **What happened:** <one line>

![<page> · desktop](https://github.com/<OWNER>/<REPO>/raw/<sha>/<path>.png)
<!-- /factory:problem -->

<!-- factory:solution -->
## Solution
- <one change per bullet>
- Docs: <url> — <the one fact it settled>   (or: Docs: none needed — no third-party surface)
<!-- /factory:solution -->

<!-- factory:ac -->
## Acceptance criteria
- [ ] <AC1 text>\
  ↳ not verified yet: QA has not run
- [ ] <AC2 text>\
  ↳ not verified yet: QA has not run
<!-- /factory:ac -->

<!-- factory:history -->
<details><summary>Iteration history</summary>

| Lane | Done | Time | Details |
|---|---|---|---|
| 🔨 builder | ✅ | <factory-pr-body.sh --time> | draft · `<sha>` |

</details>
<!-- /factory:history -->

<!-- factory:risk -->
## Risk
🟢 **Low** · <one line: what could break and what limits it>
- **Door:** <two-way | one-way> · <how to undo, or why it cannot be undone>
- **Blast radius:** <short label> · <who breaks if this is wrong>
<!-- /factory:risk -->
```

History rows by lane: `🔨 builder` · `🔍 qa` (`❌ v1` / `✅ v2`, details = evidence folder) ·
`🧐 reviewer` (`❌ bounced` / `✅ merged`, details = finding ids or `squash <sha>`). Time comes
from `factory-pr-body.sh --time --config <cfg>` (config `timezone`).

Status card lines: `> [!NOTE]` + `🔨 Building` / `⏳ In QA` / `⏳ In review · round N` ·
`> [!TIP]` + `✅ Merged · <sha>` · `> [!WARNING]` + `🛑 Blocked · <reason>`. Each names the AC
count and the head commit, so evidence is never read against a different one.

No "Not verified" and no "Next" section: an unchecked AC with its one-line reason says what is
not proven. Merged with a failing check (the 💳 CI-budget bypass) → the Reviewer writes the
`redcheck` block first:
`> [!WARNING]` / `> 🔴 Merged with a failing check: <check> · <why it was safe>`, and names the
check in `risk` too.

## PR review-comment threads — prefix + resolution protocol

Reviewer findings use **line-level review comments** (resolvable threads). Each finding MUST start with the lane that owns the fix — `[builder]`, `[qa]` or `[reviewer]` — then a label (`[blocker]`, `[issue]`, `[suggestion]`, `[nit]`, `[question]`, `[praise]`; writing-standard.md § 4). Read `[QA]` and `[review]` on older PRs as `[qa]` and `[reviewer]`. [PR author notes](pr-author-notes.md) have their own format; read all replies before treating a thread as explanation only.

Examples:

```
src/api/stream.ts:54   [builder] [blocker] uses `new Date()` — replace with `clock.now()`.
e2e/streaming/ttfb.spec.ts:18   [qa] [issue] spec asserts status only — add a TTFB assertion.
```

**Resolution rules (each lane only scans the current branch's PR):**

| Lane exiting | Must resolve | Refusal action |
|---|---|---|
| Builder (Building → QA) | All `[builder]` threads on this PR | Stay in Building, fix, then exit |
| Tester (QA → Review) | All `[qa]` threads on this PR | Stay in QA, fix, then exit |
| Reviewer (approving merge) | All findings and human requests; any conversations GitHub requires resolved | Bounce: `[builder]` open → Ready; `[qa]` open → QA; unresolved human decision → Blocked |

Threads are resolved via `gh api graphql` `resolveReviewThread` mutation when the fix is committed.

## Lane lifecycles (per card)

In [run-lanes.md](run-lanes.md): Builder pre-flight, Builder, Tester (with the screenshot embed
format), Reviewer and the merge protocol.

## Commenting cadence (issue + PR, every lane)

Every lane writes BOTH on every exit, in the comment format of writing-standard.md § 4:

```
[<role>] [<label>] <status-emoji> <status> · <context>
Did: <one line>
✅ Done: <what passed or landed, with sha / file:line / command>
❌ Not done: <what failed or was skipped, and why>   (omit when nothing)
Next: <builder | qa | reviewer | owner | none>
```

- Role = who writes it: `builder` · `qa` · `reviewer` · `collect` · `orchestrator`. Label for a
  lane exit is `report`; `blocker` for a Block comment.
- ≤ 8 lines. Evidence before prose. An unchecked thing is never implied to pass.
- NEVER list changed files — the PR shows them. No restating the issue, no adjectives.
- Machine lines go last and do not count: `Local tests:` (Tester and Builder, the exact command
  the Reviewer reruns), `gh-quota-on-exit:`, `blocked-by:`.
- Run the prose through `humanizer` when installed (else the plain-words rules in
  writing-standard.md).
- The **issue comment** is the same header plus the PR link; the PR comment carries the detail.

Builder exit (PR):

```
[builder] [report] ✅ built · round 1
Did: added /api/stream and the client SSE consumer; no schema change, no new deps
✅ Done: AC1 stream opens `streaming.test.ts:12` · typecheck clean · `abc1234`
❌ Not done: AC2 TTFB under load — no load harness here
Next: qa
Local tests: npm test --run streaming
gh-quota-on-exit: graphql=4120/5000 rest=4870/5000
```

Builder exit (issue):

```
[builder] [report] ✅ built · PR #87 @ abc1234
Next: qa
```

Tester fail (issue and PR — screenshots mandatory for any UI-touching AC):

```
[qa] [report] ❌ failing · v1
Did: ran AC1–AC2 on desktop + mobile against `abc1234`
✅ Done: AC2 CLS 0.04
❌ Not done: AC1 TTFB 1240 ms (want < 800) — fixed looks like first byte under 800 ms
Next: builder
Local tests: npx playwright test e2e/streaming

| Viewport | Screenshot |
|---|---|
| Desktop 1920×1080 | ![desktop](https://github.com/<OWNER>/<REPO>/raw/<SHA>/docs/factory-board/runs/issue-42-qa-v1/desktop.png) |
| Mobile 375×667 | ![mobile](https://github.com/<OWNER>/<REPO>/raw/<SHA>/docs/factory-board/runs/issue-42-qa-v1/mobile.png) |
```

A pass uses the same table with screenshots of the **working** UI per AC.

Reviewer merge (issue):

```
[reviewer] [report] ✅ merged · `ef67890` on staging
Did: path Build → QA ❌ v1 → Build → QA ✅ v2 → Review ✅ · truth 95/100
Next: none
```

Block exits use the same header (`[<role>] [blocker] 🛑 blocked`) and the fields of
`block-template.md`. A card dropped on purpose (out of scope, won't do) is closed as not planned
and moved to Done with a `[<role>] [report] 🤷 dropped · <reason>` comment — there is no Skipped
column.

## Per-tick logic (~30s cadence)

```
1. Refresh project items + column counts via gh api
2. Re-validate preconditions (auth, pre-flight, columns)
3. Downstream-first dispatch by lane capacity:
   ├─ Review has cards + Reviewer idle → dispatch top of Review
   ├─ QA has cards + Tester idle       → dispatch top of QA
   └─ Ready has cards → top card labelled `qa` + Tester idle → Tester;
                         otherwise Builder idle → Builder

   Allocation rule: at most ONE worker per lane at a time.
   Max concurrency = 3 total workers (Builder + Tester + Reviewer),
   but never 3 Builders from a Ready backlog. GitHub issue assignees prevent two workers claiming the same card;
   the runner still must track lane idleness separately to prevent multiple
   same-lane workers.
4. Wait for any lane to finish OR 30s timeout
5. Re-read project state (lane may have moved a card)
6. Loop until done conditions met
```

## Worker contract (every lane on claim)

Claim uses a **GitHub Issue assignee mutex** — atomic compare-and-set via `gh issue edit --add-assignee`. Labels are descriptive only; the assignee is the lock.

```
1. ATTEMPT CLAIM (atomic):
   ├─ `gh issue edit <N> --add-assignee factory-board-bot[bot]`
   │      (if a different assignee is already set → 422; treat as "already claimed")
   ├─ On 422 / conflict → another worker has it; skip this dispatch.
   └─ On success → continue. Apply descriptive label
       (loop:in-build / loop:in-qa / loop:in-review) for UI clarity only.
2. SANITY CHECK: issue body has `## Acceptance Criteria` with ≥1 bullet
   ├─ Missing → write the full Block template (see §4) with reason ❓
   │           release claim (`gh issue edit --remove-assignee`)
   │           move card to Blocked, continue with next card.
   └─ Present → proceed.
3. Do the lane's work (build / QA / review).
4. If this lane opened a PR or pushed changes, refresh [PR author notes](pr-author-notes.md).
   Comment evidence on issue + PR (writing-standard.md § 4) and rewrite your PR body blocks.
5. Move card to next column (or Blocked with the full §4 template; dropped on purpose → closed, Done, 🤷 comment).
6. RELEASE CLAIM (`gh issue edit --remove-assignee factory-board-bot[bot]`) and remove descriptive label.
```

The `factory-board-bot[bot]` identity is either (a) a GitHub App installed on the repo, or (b) the user's own account on solo projects — onboard step 2 picks which. The assignee mutex is reliable because GitHub serializes assignee writes per issue.

### Anti-zombie addendum (added 2026-05-22 after #381 worker storm)

Worker-side assignee claim alone is **not sufficient** — `claude -p` cold-start takes 10–30s, during which the dispatcher's next tick can fire another worker for the same card. The 2026-05-21 first-run produced **7 racing workers** (3 on #381, 4 on #382) before the dispatcher died from rate limit.

The dispatcher MUST also:

1. **Claim BEFORE spawning the worker** — `try_claim_assignee` runs in the dispatcher and only proceeds to `nohup claude -p` if it wins the assignee write. Closes the cold-start race.
2. **Write a local in-flight lock** — `.claude/factory-board/inflight/<issue-N>` contains the worker PID. `top_card_in_column` skips any issue with a live lock even if the assignee write hasn't propagated yet.
3. **Cap one worker per lane** — track `BUILD_PID` / `QA_PID` / `REVIEW_PID`; do not dispatch to a lane whose prior PID is still alive.
4. **Reap stale locks each tick** — `reap_finished_locks` removes any lock whose PID no longer exists.
5. **Orphan-scan on startup** — refuse to start if any `claude -p .*factory-board run` worker is already running from a prior crashed dispatcher.
6. **One board read per tick** — `factory-card.sh items` once per tick, not per column lookup (~1 GraphQL point per 100 cards).

The three locks (assignee, in-flight file, lane PID) are defense in depth: any one of them alone has a race window; together they make a duplicate dispatch effectively impossible.

## Halt gates

In [run-halts.md](run-halts.md), with the rebase pass, the wave-start sweep and the root-cause hash.

## Done conditions

The loop exits cleanly when:
- All active-pipeline columns are empty; OR
- Only Blocked/Done cards remain (Backlog is not part of a run); OR
- A halt gate fires.

## Run manifest

```
docs/factory-board/runs/<YYYY-MM-DD>-<slug>.md
```

Records: config used, columns, target, per-card history (claim → completion → next column with evidence links), halt gates, final counts, per-lane wall-clock, resume command.

## Notification cadence

When the board opted in to Slack (`notifications.slack: true`) and a token is set, the orchestrator also posts the start, Block, block-rate and
final notifications to the team channel with `.claude/bin/factory-notify.sh`; per-card completions
need no post, because every board move posts by itself. Rules: [slack-channel.md](slack-channel.md).

- **Start** — project, initial column counts, link to live status: `factory-board status`.
- **Per card completion** — `✅ Tester → #41 passed all checks → Review`.
- **Per Block** — short headline + reason tag (`⛔ #19 blocked → 🔐 missing OPENAI_API_KEY`) + link to the full §4 template comment on the issue.
- **Every 10 dispatches** — brief column-count snapshot.
- **Block-rate alert** — when Blocked count exceeds `config.block_rate_alert_pct` of initial Ready: ping with breakdown ("11/30 Ready cards blocked: 🔐×6, 💳×3, ❓×2 — see project board"). One-shot per run (does not re-fire).
- **Final** — end column counts, total moved to Done, blockers (with reason-tag breakdown), total wall-clock.

## Worker rate-limit etiquette (read before any burst of gh calls)

Workers share the dispatcher's gh-auth token bucket. The dispatcher's `gh_rate_guard` does NOT protect worker traffic. Every worker MUST follow `rate-limit-etiquette.md` (in this directory):

- Move and read cards with `.claude/bin/factory-card.sh --config <cfg> move <issue> <Status>` / `status <issue>` — 1 GraphQL point. Every "move card X → Y" in the lifecycles above means this call. Comments, labels and PR reads go over REST (`rate-limit-etiquette.md` → "Price list").

- Source `.claude/bin/factory-gh-guard.sh` at worker start.
- Call `factory_gh_guard_check 200` before any burst of gh calls (thread reads, sub-agent spawn, exit verification).
- Adversarial sub-agents are capped at 50 gh calls each — prefer `git blame` (local) over `gh api graphql`.
- Final PR handoff comment MUST include `gh-quota-on-exit: graphql=<n>/5000 rest=<n>/5000` (use `factory_gh_guard_summary`).
- On 403 / secondary-rate-limit: sleep 60s, re-check at threshold 500, then resume.

## Worker self-check (mandatory on exit, every lane)

Before releasing the claim assignee and exiting, every worker MUST verify:

- [ ] Issue comment AND PR comment both written (per "Commenting cadence" above).
- [ ] Card column move's mutation returned success. **Trust the exit code of `factory-card.sh move`** — a re-read of the board was the per-worker quota tax (`rate-limit-etiquette.md` §3). If the mutation returned non-zero, preserve its unknown outcome, leave the assignee in place, and pause the run locally. Reconcile the remote card state before any repeat; never blindly retry a write or depend on a successful halt comment.
- [ ] Claim assignee released (`gh issue edit --remove-assignee <bot_identity>`) and the descriptive `loop:in-*` label removed.
- [ ] On failure handoff: `root-cause-hash:` line is present in the PR handoff comment (per [run-halts.md](run-halts.md) → "Root-cause hash").
- [ ] On Block/Skip exit: the full template from `block-template.md` is populated on BOTH the issue and the PR (if a PR exists); the reason emoji is one of the nine in the vocabulary table (🔐 💳 🔑 ❓ 🛡 🧑 🤷 📦 🎨).
- [ ] `gh-quota-on-exit:` line appended to PR handoff comment.

A worker that cannot satisfy this checklist must NOT release its claim. It either fixes the gap and re-checks, or — if the gap itself is structural (e.g., GitHub API refusing to move the card) — it leaves the assignee in place and writes a halt comment so the runner's "no progress for 3 ticks" gate can fire deterministically.

## Known issues

In [run-halts.md](run-halts.md) → Known issues.

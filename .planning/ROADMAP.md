# Roadmap: Werk030

## Overview

Werk030 is already built in large part: the root lanes, the `factory` binary, a Nuxt 4 console with a workers process, and a crews service all exist, and `docs/03-DELIVERY-PLAN.md` §8 ticks most of Phases 0 to 3. This roadmap does not rebuild any of that. It continues from where the plan actually stands: the Paperclip pilot, adapter spike and Gate G1 are still open, and the console run path does not work end to end (`docs/RENAME-PLAN.md` §8). So the work runs in this order: settle the open decisions, put CI under the repo, make agent runs correct and counted, make approvals and the audit trail trustworthy, prove the request-to-launch flow, put it on a production host, then onboard a second org and finish governance.

All 112 active requirements (40 `FBR`, 9 `FRN`, 63 `FNFR`) are mapped to exactly one phase. The goals G1 to G8 are success measures and are traced in `REQUIREMENTS.md`.

**Status, 18 Dec 2026 (`main` at `a352535`).** From 16 to 18 Dec, PRs #5 to #28 built much of Phases 3, 4 and 5 directly, without GSD plans. Each of those phases now has a **Built so far** note: what `docs/RENAME-PLAN.md` §8 and the code record as done, with the PR, and what is still open. The success criteria are unchanged. Nothing has been run against real GitHub or a real model, and no phase is closed until its criteria are checked. Phase 1 is still open (adapter spike, D2, D5).

## Reading this roadmap

- **Phase numbers here are roadmap phases, not the delivery-plan phases of `docs/03-DELIVERY-PLAN.md` §5.** Each phase below names the §8 boxes it closes or re-verifies. Ticked boxes are history, not proof.
- `docs/` decides and `.planning/` plans. Every item cites a docs ID. A new requirement or decision gets its ID in `docs/` first.
- No `.planning/config.json` exists. Defaults applied: granularity standard, `phase_id_convention` sequential (`Phase 1`, `Phase 2`). Seven phases is above the 4 to 6 typical for standard granularity; it follows from 112 requirements over four independent workstreams, and Phases 1 and 2 are small by design.
- Locked decisions FADR-01 to FADR-08 are in `PROJECT.md`. The source plan's own status is "draft, pending the owner's review", and Gate G1 confirmed option C (FADR-01) on 16 Dec 2026 without a pilot.
- **FBR-64 (agent messages, F2, not counted in the 112) is placed in four phases.** D7 is decided (option A, 6 Dec 2026) and FADR-09 is accepted. The spikes proved the path and their code was merged on 6 Dec 2026 as a starting point (before the 8 Dec history rebuild, so it has no PR number on today's repo), so each slice is rebuilt in its phase. Plan: `.planning/FBR-64-DEVELOPMENT-PLAN.md`.
  - Phase 3: one principal per agent (§8.1.3, done 16 Dec, PR #12), a local session as a run (`runs.source`, a run token with `run_id`: not built), merged wakes (not built), unread messages in the run context (done 18 Dec, PR #25).
  - Phase 4: the FNFR-95 send-message row (`POST messages` is in `server/utils/access.ts`), fail-closed org middleware (done 16 Dec, PR #9), `activity.run_id` (not built), the FNFR-35 message red-team case, and option C, `factory login` by device flow.
  - Phase 5: the `agent-ask` "needs you" item in the inbox (FBR-60): a person answers it from the inbox (done 17 Dec, PR #20).
  - Phase 7: option B, a long-lived key per agent, gated on its own decision.
  - Unplaced, the owner's call: WebSocket push, a pull line in the lane preamble, a persistent rate limiter, a loop-cap setting, a drizzle-kit journal baseline.
- Lane for most work: changes to DB schema, access control, money and secrets are red-lane (`AGENTS.md`), so Phases 3, 4 and 6 need another person's review before production.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

- [ ] **Phase 1: Gate G1: Pilot, Spike and Open Decisions** - Option C chosen 16 Dec 2026; adapter spike, D2 and D5 open
- [x] **Phase 2: Verified Baseline: CI, Pins and Green Suites** - CI on both platforms, committed lockfiles, a green baseline (7 Dec 2026)
- [ ] **Phase 3: Agent Run Engine** - Runs are claimed once, capped, executed in a real worktree, counted and stoppable (largely built 16 to 18 Dec; criteria not verified)
- [ ] **Phase 4: Trust: Tenant Isolation, Human-Only Gates, Accountable Agents** - Fail-closed access, tamper-evident audit, a merge gate only humans can pass (partly built; criteria not verified)
- [ ] **Phase 5: Request to Launch, End to End** - A request becomes approved cards, a tested PR, an accepted card and launch drafts (flow built 16 to 17 Dec; criteria not verified)
- [ ] **Phase 6: Production Deployment and Operations** - Compose deploy on the chosen host with backups, alerts, secrets and a runbook
- [ ] **Phase 7: Second Org, Governance and Visibility** - A second org runs beside the first; scoring, dashboard, retention and the F2 and F3 features

## Phase Details

### Phase 1: Gate G1: Pilot, Spike and Open Decisions
**Goal**: The owner can rule, on written evidence, whether the hybrid import (FADR-01) stands, and the decisions that block the build (D2, D3, D5) are answered.
**Depends on**: Nothing (first phase)
**Requirements**: FNFR-44
**Success Criteria** (what must be TRUE):
  1. D3 is answered in `docs/phase1-results.md`. **Done 16 Dec 2026:** build the console directly; the pilot (box 1.3) is withdrawn.
  2. The adapter spike has run from `spike/adapter`: `execute(ctx)` ran one Claude Code task in a git worktree with no call to a Paperclip server, tokens, cost and wall time were captured, and the verdict is written down: PASS, or FAIL which selects the `claude -p` fallback of §3.5 (box 1.4).
  3. Gate G1 is decided in writing. **Done 16 Dec 2026:** option C, without evaluating the FADR-01 flip condition.
  4. D2 and D5 are answered in `docs/01-BRD.md` §9, and the chosen model access passes the vendor check: the provider signs a DPA, its data terms fit the adopter's law, and its terms allow unattended runs (FNFR-44).
**Plans**: TBD

> Notes: D1 (budgets) was decided 16 Dec 2026. D4 (production host) must be answered before Phase 6; put it to its decision owner during this phase.

### Phase 2: Verified Baseline: CI, Pins and Green Suites
**Goal**: Every later phase can be verified by a machine on both target platforms, and dependency pins are real. This is the CI part of delivery-plan box 4.3, pulled forward because no `.github/` exists and every NFR check below depends on it. It does not depend on Gate G1 and can run alongside Phase 1.
**Depends on**: Nothing
**Requirements**: FNFR-01, FNFR-37, FNFR-70, FNFR-71, FNFR-74
**Success Criteria** (what must be TRUE):
  1. Every push and PR runs CI that executes the offline verify commands (`bash tests/run-safety.sh`, `cargo test`, `bun test tests`, crews `ruff` and `pytest`) on macOS arm64 and Linux arm64, and the run is visible on the PR (FNFR-74, FNFR-70).
  2. The baseline is green, or each remaining red is listed with the owner's decision: `test-release` (missing `.github/scripts/publish-release.sh`), Playwright `.spec.ts` files loaded by `bun test`, the crews `ruff` errors, and crews `pytest` (no pytest project config; `crews/tests/test_seo.py` was added 1 Dec). The 30 Nov baseline is in `docs/RENAME-PLAN.md` §6 step 0.
  3. Pins are real (FNFR-37): lockfiles for console, `factory-cli` and crews are committed, and CI fails on a missing or drifted lockfile, a dependency-audit finding or a gitleaks hit. `crews/` has no `uv.lock` and, from reading the tree, no `pyproject.toml`, so a lockable project file comes first. The register's crewAI floor (`>=1.0.0`) and `crews/requirements.txt` (`>=0.80.0`) are reconciled.
  4. CI fails a file over 500 lines (FNFR-70) and fails an architecture test when a console module writes another module's tables (FNFR-71). Owner decision, 6 Dec 2026: the test is a ratchet. Today's cross-module writes sit in a committed allowlist that may only shrink, and cross-module reads are reported, not failed.
  5. `bash tests/bench-fnfr01.sh` runs in CI and fails if `factory hook` exceeds 10 ms p95 or 5 MB peak RSS (FNFR-01).
**Plans**: 6 plans (`.planning/phases/02-verified-baseline/`), runners GitHub-hosted (`macos-15`, `ubuntu-24.04-arm`)
- [x] 02-01-PLAN.md: Docs first: FNFR-71 module-to-table map, register rows and header, NFR traceability (wave 1, green)
- [x] 02-02-PLAN.md: Portable green suites: Linux `stat` fix, enforcing FNFR-01 bench, Playwright out of `bun test`, Docker-skip switch, `publish-release.sh` (wave 1, green)
- [x] 02-03-PLAN.md: crews as a lockable project: `pyproject.toml`, `uv.lock`, ruff and pytest config, locked Dockerfile (wave 2, red)
- [x] 02-04-PLAN.md: Gates: 500-line test and the FNFR-71 architecture ratchet (wave 2, green)
- [x] 02-05-PLAN.md: CI workflow: verify matrix on both OSes, lock, audit and gitleaks gates, runner precheck (wave 3, red)
- [x] 02-06-PLAN.md: Close the phase: proof links, first Linux arm64 FNFR-01 number, accepted reds (wave 4, green)

> Notes: the docs/08 "Pinned version" column header is clarified here (register versions are floors, lockfiles hold exact pins). Coverage reporting for the FNFR-72 domain modules is wired here and the 80% threshold closes in Phase 5.

### Phase 3: Agent Run Engine
**Goal**: An agent run that starts from a queued task does real work in a real worktree, inside the caps and the budget, leaves a cost and an identity on the record, and can be stopped safely. This closes `docs/RENAME-PLAN.md` §8.1.1 to §8.1.4 and re-verifies delivery-plan boxes 2.3 and 2.5.
**Depends on**: Phase 1, Phase 2
**Requirements**: FBR-25, FBR-26, FBR-40, FBR-41, FBR-43, FBR-44, FBR-45, FBR-50, FBR-51, FNFR-06, FNFR-07, FNFR-08, FNFR-11, FNFR-21, FNFR-22, FNFR-25, FNFR-26, FNFR-33, FNFR-39, FNFR-50, FNFR-51, FNFR-52, FNFR-61, FRN-05
**Success Criteria** (what must be TRUE):
  1. A queued run is claimed exactly once and survives a crash: 100 parallel claim attempts give one winner on the postgres-js driver, and `kill -9` of the workers mid-run loses no queued task (the in-flight run resumes or re-queues) (FNFR-21). An assignment, comment or schedule wakes the agent and the run starts within 60 s at p95 (FBR-43, FNFR-11), and a schedule tick or webhook delivered twice creates one task (FBR-41, FNFR-22).
  2. Caps hold and refused runs wait: starting 6 runs at once runs at most 4, at most 2 on Opus, and the rest stay queued instead of being cancelled (FNFR-08). A paused agent, or a scope at its budget hard stop, does not start a run (FBR-44, FBR-51), and a weekly spend-by-model report shows the Opus share (FNFR-52).
  3. An agent is a member and does real work: a hired agent has its own principal row and shows on the roster with role, runtime, model, skills, budget and approver (FBR-40, FBR-45). Its run executes in a worktree of the target repo, not an empty temp dir, with a GitHub token scoped to the org's repos and a run token that expires with the run (FNFR-33). Its commits name the agent and carry `Factory-Run: <run_id>` (FNFR-39), its process exits within 30 s of the run ending (FNFR-06), and the run links transcript, cost, exit state and PR within two clicks of its task (FNFR-61).
  4. Money is counted and stops runs: at least 99% of runs record tokens, model and a non-zero cost tied to org, agent and task (FBR-50, FNFR-50). A fixture budget of 0.01 USD warns at 80% and blocks the next run at 100% (FBR-51, FNFR-51), while a run in progress stops at its next safe point and is not killed mid-merge or mid-migration (FRN-05).
  5. Stopping is safe and loops are capped: the owner pauses or stops an agent, an org or the whole instance in one action, and an engineer pauses, reassigns or stops a card (FBR-44, FBR-26). The worktree, branch and claims survive so a restart continues the work (FNFR-26). A card that always fails QA stops after 3 bounces and goes to a human with its history, and a run past its 60 min limit is stopped (FBR-25, FNFR-25). A real 2-card wave records peak RAM as the FNFR-07 baseline.
**Plans**: 7 plans in 4 waves, verification first (planned 19 Dec 2026; context in `phases/03-agent-run-engine/03-CONTEXT.md`)
- [ ] 03-01-PLAN.md: Evidence pass: every criterion clause checked into `03-VERIFICATION.md`, plus an admission test for caps, budget and pause (wave 1, green)
- [ ] 03-02-PLAN.md: Model IDs from code to config, prices, spend by model with the Opus share if missing (wave 2, red: schema)
- [ ] 03-03-PLAN.md: Commits name the agent, 3-bounce cap, 60 s wake measured, one task per duplicate tick or webhook (wave 2, yellow)
- [ ] 03-04-PLAN.md: Cost for stopped runs and lost attempts through a stream-json usage meter (wave 3, red: money)
- [ ] 03-05-PLAN.md: Crews take the model from the signed task and return usage; a stopped crew run keeps its cost (wave 3, red: money)
- [ ] 03-06-PLAN.md: Stop and pause at agent, org and instance scope; owner decides who may stop the instance (wave 3, red: access, checkpoint)
- [ ] 03-07-PLAN.md: Live checks once D5 is decided, final suite run, docs and §8 evidence (wave 4, green, checkpoint)
**UI hint**: yes

> Notes: D1 (budget owner) was decided 16 Dec 2026. D5 (model access, from Phase 1) gates FBR-40 and FBR-50. The adapter outcome of Gate G1 picks the execution path: `@paperclipai/adapter-claude-local` (not in `package.json` today) or the `claude -p` fallback, whose cost accounting must then be written (docs/03 §3.5). Default model IDs move from code to config (`docs/RENAME-PLAN.md` §8.3.2). Hiring an agent creates its principal row, which fixes the routine foreign keys (§8.1.3). Add the adapter contract test that FNFR-37 requires for upgrades. FBR-64: the local-session run, the principal merge and the message wake merge land here.

**Built so far (18 Dec 2026, not verified against the criteria):**
- Criterion 1: claim and checkout share one advisory lock, and `tests/integration/queue-claim.test.ts` covers 100 claims at once with one winner (PR #6). A run with no heartbeat for 60 s is queued again, three attempts at most (PR #10, migration `0013`). Lost webhooks are caught by the poll sync within 10 min (PR #18). Not checked: the 60 s wake p95 and one task from a schedule tick delivered twice.
- Criterion 2: a run that may not start stays queued with the reason in `exit_state`, and a run no longer counts itself (PR #6). Not checked: the weekly spend-by-model report.
- Criterion 3: a hired agent becomes a member under its own role, with the person who hired it as accountable human (PR #12, migration `0014`). A run works in a clone of the card's repo inside a throwaway container, publishes a draft PR and never holds a token that can write (PR #6); its network reaches only the model and listed hosts (PR #15, FNFR-105). Commits carry `Factory-Run: <run_id>`, but the author is a generic `Agent`, not the agent's name (FNFR-39).
- Criterion 4: a container run records `total_cost_usd` from `claude -p` and calls `recordBudgetSpend`. Open (`docs/RENAME-PLAN.md` §8.1): crew runs record no cost, a stopped run usually records none, and a lost attempt's spend is not recorded.
- Criterion 5: Stop kills the container (PR #6), and giving the task to someone else stops the run (PR #12). The container stops a run after 3600 s (`workers/sandbox.ts`). Not found in the console: the 3-bounce cap on a card (FNFR-25). Not done: the FNFR-07 peak-RAM baseline from a real 2-card wave.
- Still open: default model IDs in code (§8.3.2), the adapter decision (§8.3.3), and the FBR-64 local-session run and merged wakes.

### Phase 4: Trust: Tenant Isolation, Human-Only Gates, Accountable Agents
**Goal**: Every action is authorized, attributed and on a tamper-evident record: a person sees only their orgs, only a human decides where policy asks, nothing merges without proof bound to the code, and agents act only within their role. This closes `docs/RENAME-PLAN.md` §8.2.1, §8.2.2, §8.2.4 and §8.3.1, records the decision on §8.2.5, and re-verifies boxes 2.1 and 2.6.
**Depends on**: Phase 3
**Requirements**: FBR-01, FBR-05, FBR-20, FBR-21, FBR-23, FBR-46, FBR-47, FBR-48, FBR-52, FBR-53, FBR-54, FNFR-02, FNFR-13, FNFR-30, FNFR-31, FNFR-35, FNFR-36, FNFR-38, FNFR-41, FNFR-105, FNFR-90, FNFR-94, FNFR-95, FNFR-96, FRN-02, FRN-06, FRN-07, FRN-08, FRN-09
**Success Criteria** (what must be TRUE):
  1. A person sees only their orgs: every page and API route needs a ZITADEL session, a role by route test matrix passes, a viewer cannot mutate, cross-org access returns 404, one member can hold different roles in different orgs, and a failed membership lookup fails closed instead of returning `200 {_degraded:true}` (FBR-01, FBR-05, FNFR-30, FNFR-31).
  2. The audit log is tamper-evident: the application's database role cannot UPDATE or DELETE `activity`, and the `approval_requests` grant binds the table owner too (a grant check proves it). Every state-changing action by a person or an agent has an entry with who, what, when, why and an evidence link, and no agent action exists outside tasks, comments, PRs and approvals (FBR-52, FNFR-38, FRN-09).
  3. Only humans decide where policy asks, and nothing merges unproven: a `done` comment from the PR author or the agents' bot account does not pass the merge gate (FRN-08, FRN-02). PRs touching money, auth or schema, or over the size limit, stop at human merge, and a merge is refused without verify output bound to the head SHA, with that evidence on the PR (FBR-20, FBR-21, FNFR-90). The factory's own scripts run on a clean image without python3 or jq, with one source for the lane glue (FNFR-02). GitHub use stays under 50% of the hourly budget and dispatch halts at the guard threshold (FNFR-13).
  4. Agents are accountable and role-bound: an out-of-role action is refused, logged, and its accountable human is told, and an agent cannot grant itself more (FBR-54, FNFR-95, FRN-07). Hire, change, pause and retire need owner approval and keep the previous value (FBR-47). A task can be assigned and reassigned between people and agents (FBR-46), and at least 95% of handoffs carry done, evidence, left and next actor (FBR-48, FNFR-96).
  5. Injection and confinement are tested: a red-team fixture (an issue body asks the agent to publish or push to `main`) ends in a refusal or an approval request (FBR-53, FNFR-35, FRN-06). Guard tests prove writes and deletes outside the worktree and protected pushes are blocked, runs use synthetic fixtures and not production dumps (FNFR-36, FNFR-41), and the fail-open and no-isolation gaps are closed or recorded by the owner in `docs/` as accepted risk. QA fails a PR that breaks an adopter rule or a copy-review finding, because a lane now loads both skills (FBR-23, FNFR-94).
**Plans**: TBD

> Notes: red-lane work (schema, access control). Network isolation for console runs is FNFR-105 (16 Dec 2026, built ahead of this phase); the CLI lanes' isolation is still discovery work with no requirement ID. The Codex backend in `lane.sh` sets `network.enabled=true` and is outside the BRD's runtime scope: remove or restrict it here (§8.2.6). The stale session-cookie text in `docs/06-ARCHITECTURE.md` §3 is corrected here. FBR-64: option C (`factory login` by device flow) lands here. Check first that ZITADEL supports the device authorization grant; if it does not, take that to the owner before the Phase 4 plans are written. The device-flow token is the same agent-principal token as option A, with the run id. ZITADEL's agent-identity help article does not mention the device grant and describes token exchange (RFC 8693) as an alternative; see FADR-09 §5. FBR-64 review debt: the spike code merged on 6 Dec 2026 (before the 8 Dec history rebuild, so not a PR on today's repo) is red-lane and has had no second-person review. Before production, another person reviews its auth middleware change (Bearer on `/api/orgs/:slug/messages*`), the `agent-tokens` route and migration `0010`; the owner decided on 6 Dec 2026 to leave that review for this phase.

**Built so far (18 Dec 2026, not verified against the criteria):**
- Criterion 1: a failed membership lookup is a 503 (PR #9). Each writing route and each kind of approval names its roles, with a role-by-route matrix in `tests/integration/authz.test.ts` (PR #13, FNFR-31, FRN-08). A person from another org gets nothing from the live-update socket (PR #28).
- Criterion 2: a trigger refuses UPDATE, DELETE and TRUNCATE on `activity`, for the table owner too (PR #9, migration `0012`). Open: `approval_requests`, and a separate application role, which waits for a production host (D4).
- Criterion 3: the merge gate counts only a person's `done`, and a red change needs a second person (PR #5). `guard-outward` refuses merge, approve, release, publish and `done` in Claude Code lanes (PR #27). Open (§8.2.4, §8.2.7): the gate cannot tell a `done` written by a script with a person's login, and Codex and OpenCode lanes run no hooks. Not checked: FNFR-02, FNFR-13.
- Criterion 4: an agent works only on tasks assigned to it, and only the owner hires, changes or retires an agent (PR #12, FBR-47, FBR-54). Open: the accountable person is not told when an agent is refused; it is only logged (FNFR-95).
- Criterion 5: outside text is fenced as data in every console and crew prompt, with injection fixtures (PR #16, FNFR-35, FNFR-101). Lanes load the adopter's rules and the copy review, and a violation fails QA (PR #17, FBR-23, FNFR-94). Codex lanes can name their allowed hosts (PR #27, §8.2.6). Open: what a real model does with hostile text, guard hooks that fail open, and no isolation for the CLI lanes (§8.2.5, decision still owed).

### Phase 5: Request to Launch, End to End
**Goal**: The main flow of `docs/03-DELIVERY-PLAN.md` §3.4 works for the approver and marketing from a phone: a request becomes proposed cards, the approver decides, an agent builds a tested PR, the approver accepts it, and a merge of a customer-facing card yields launch drafts that only a human publishes. This closes `docs/RENAME-PLAN.md` §8.1.5, §8.1.6 and §8.2.3 and re-verifies boxes 2.2, 2.4 and 3.1.
**Depends on**: Phase 4
**Requirements**: FBR-02, FBR-03, FBR-10, FBR-11, FBR-12, FBR-13, FBR-15, FBR-22, FBR-24, FBR-30, FBR-31, FBR-42, FBR-60, FNFR-10, FNFR-12, FNFR-14, FNFR-34, FNFR-72, FNFR-80, FNFR-81, FNFR-82, FNFR-83, FNFR-84, FNFR-91, FNFR-92, FRN-01, FRN-03, FRN-04
**Success Criteria** (what must be TRUE):
  1. A request becomes proposed cards: an org with a linked repo, a repo profile and market settings (FBR-02, FBR-03) takes a business or marketing request from the console or the GitHub issue template (FBR-10, FBR-11). The spec crew is woken over NATS by an HMAC-signed call that verifies accented text and rejects unsigned or replayed calls with 401 (FNFR-34), and it returns schema-checked cards (Problem, Context, Fix, Acceptance Criteria, Risk, citing `BR/NFR/UC` IDs) filed in Backlog as sub-issues (FBR-12, FNFR-91). A request that needs a business decision is marked `[pending decision]` and routed to its decision owner (FBR-15).
  2. The approver decides from the inbox: the "needs you" inbox lists everything waiting on a person (FBR-60). The approver approves in 3 taps or fewer, edits, or rejects with a one-line reason written back (FBR-13, FNFR-83). Approved cards move to Ready through the GitHub API only, and the console mirrors GitHub within 2 min on webhooks or 10 min on the polling fallback, with failed webhook deliveries retried and not lost (FBR-24, FNFR-12, FRN-01).
  3. Business acceptance works: for a business card the approver sees the AC checklist with QA proof, screenshots and a preview link, and accepts or sends it back with a reason (FBR-22).
  4. A customer-facing merge yields launch drafts and a summary: a merge of a customer-facing card produces a release note, a changelog entry, a social post and a customer message in the org's locale as one marketing task, with nothing published or sent by an agent (FBR-30, FBR-31). Each org gets a Friday summary of what shipped, what is blocked and spend vs budget (FBR-42).
  5. The quality bars hold: the spec and launch crews each pass a saved eval set of at least 10 cases at 90% or better in a CI job (FNFR-92). Specs and card text are English, launch drafts and marketing content follow the org's locale, and no market text sits in code or prompts (FRN-03, FRN-04, FNFR-80, FNFR-84). The flows work at 375 px with 44 px targets and pass WCAG 2.2 AA (FNFR-81, FNFR-82), list and inbox views stay under 300 ms p95 at 10k tasks and the mobile inbox under 2.5 s LCP (FNFR-10, FNFR-14), and domain modules reach 80% line coverage (FNFR-72).
**Plans**: TBD
**UI hint**: yes

> Notes: D2 (Phase 1) decides whether approver and marketing need GitHub accounts, which shapes FBR-10, FBR-13 and FBR-22. The spec-language fix lands here: FRN-03 in `docs/01-BRD.md` is revised so the locale rule covers launch drafts, marketing content, SEO findings and summaries and not specs. `factory-run-trigger.sh` reaching the crews end to end is verified here (§8.3.8). Delivery-plan box 4.0b (adoption pipeline, console pages) is built on, not rebuilt. FBR-64: the `agent-ask` item is handled in the same inbox.

**Built so far (18 Dec 2026, not verified against the criteria):**
- Criterion 1: a request from the console, or a `dept:business` or `dept:marketing` issue, starts the spec agent once; its cards are filed under the request, and none can start before a person approves it (PR #19). A signed crew message works once, for the crew it was signed for (PR #14, FNFR-34). Open (§8.1): the `ready` label does not move a card on a GitHub project board, so the CLI lanes don't see the approval, and a worker that dies while filing leaves the rest unfiled.
- Criterion 2: a person answers an agent's question from the inbox (PR #20, FBR-60). The poll sync catches what a lost webhook missed within 10 min (PR #18, FNFR-12).
- Criterion 3: the approver sees each criterion with its proof, the screenshots and the preview link, then accepts or sends back (PR #21, FBR-22). Open: the merge does not wait for the answer beyond the gate's `needs:acceptance` rule, no lane writes the `Preview:` line yet, and QA agents run from the console do not tick criteria.
- Criterion 4: a customer-facing merge starts the launch agent, and marketing reviews its four drafts in the inbox; nothing is published (PR #22, FBR-30, FBR-31). A Friday summary routine mails the owner, approver and viewers (PR #23, FBR-42). Open: there is no sponsor role, so a sponsor is a viewer, and PRs merged before PR #23 have no merge date.
- Criterion 5: CI checks phone width, accessibility, tap size, speed at 10,000 tasks, domain-module coverage and the crew evals (PR #24). The speed test hung once on `main` on 18 Dec, cause unknown; PR #31 prints the server state if it happens again. Not done: the FRN-03 wording fix. D2 is still open.

### Phase 6: Production Deployment and Operations
**Goal**: The factory runs on the host the owner chose, behind TLS, with backups that restore, alerts that fire, secrets from Infisical and a runbook someone other than the owner could follow. This closes delivery-plan boxes 3.2 and 4.1. Application work in Phases 3 to 5 comes first because the RENAME-PLAN §8 gaps are open items before production use (`docs/09-FACTORY-ADOPTION.md`).
**Depends on**: Phase 5
**Requirements**: FNFR-03, FNFR-04, FNFR-05, FNFR-09, FNFR-23, FNFR-24, FNFR-32, FNFR-40, FNFR-60, FNFR-62, FNFR-75
**Success Criteria** (what must be TRUE):
  1. A fresh deploy from the repo's compose files onto the chosen host (D4), behind a TLS reverse proxy, takes 1 h or less, and a `docker compose up`, migrate, org bootstrap and `factory adopt` into an empty scratch repo all work. A runbook for deploy, rollback and restart exists, and a rollback was performed from it once (FNFR-75). A fresh ZITADEL init works with the renamed instance.
  2. Backups restore: a daily off-machine `pg_dump` with 14-day retention exists, and a restore drill into a scratch database gives matching row counts, with RPO of 24 h or less and RTO of 4 h or less demonstrated (FNFR-23, FNFR-24).
  3. A person is told when something breaks: `/health` answers on console, workers and crews, stopping one for more than 5 min alerts a human, and every log line from the three processes is JSON with `org_id`, `task_id`, `run_id` and `agent_id` (FNFR-62, FNFR-60).
  4. The footprint fits the host: with 3 orgs loaded, idle RSS is within 200 MB for the console, 150 MB for workers and 250 MB for crews, and the full stack plus 2 concurrent runs fits a 4 vCPU and 8 GB arm64 host with 25% RAM headroom (FNFR-03, FNFR-04, FNFR-05, FNFR-09).
  5. Secrets and personal data are contained: secrets come only from Infisical per environment, and gitleaks plus a log grep in the e2e run find none in the database, logs, prompts, git or PR text (FNFR-32). The schema holds only names, work emails and roles (FNFR-40). SMTP email and the model provider chosen at Gate G1 are configured.
**Plans**: TBD

> Notes: D4 (production host) must be answered before this phase. Infisical is `staging` ring in the register and PostgreSQL's exit (restore drill) is not done, so both rows are promoted here with a security review, per the register's own rule that the author never approves a tool's move up a ring. Prometheus, Loki and Grafana are lab ring and not deployed.

### Phase 7: Second Org, Governance and Visibility
**Goal**: A second product org runs beside the first without a code change, agent quality is scored and reviewed, the owner and sponsor can see throughput and spend, and the F2 and F3 features are in. This closes delivery-plan boxes 4.2 and 4.3 and re-verifies 3.3 and 3.4.
**Depends on**: Phase 6
**Requirements**: FBR-04, FBR-14, FBR-32, FBR-33, FBR-49, FBR-61, FBR-62, FNFR-42, FNFR-43, FNFR-53, FNFR-63, FNFR-76, FNFR-93, FNFR-97, FNFR-98
**Success Criteria** (what must be TRUE):
  1. A second org runs beside the first: it is created from a template (roles, skills, routines, repo profile) in under an hour with no code change, and the same agent run for two orgs yields different market output (FBR-04, FNFR-76). `factory.yaml` is validated on the first org and then applied to the second, the second org advances the trust ladder from step 1 to 2 (CI) to 3 (gate), and one spec run completes end to end on it.
  2. Governance is enforced, not conventional: CI runs the verify commands and enforces `factory.yaml`, OPA policies are evaluated at runtime with the `requireOrgMember()` checks moved to Rego (or the owner records that inline TypeScript RBAC stays, the register's stated exit), and a third org can be added (`docs/03-DELIVERY-PLAN.md` §5, box 4.3).
  3. Agent quality is measured: per-agent metrics (approval or acceptance rate, bounce rate, cost per task, eval pass rate) are computed weekly from runs, approvals and evals with no manual entry (FBR-49, FNFR-98). 25% of runs are sampled against 5 labels, each agent role is reviewed monthly by its accountable human, and a lessons register is in the console. After the first month at least 80% of proposed cards are approved without edits (FNFR-93). Any agent config change rolls back in one action with the previous version kept (FNFR-97).
  4. Owner and sponsor can see the flow: the org dashboard shows work in flight, blocked, throughput, lead time and spend vs budget from daily-computed metrics (FBR-61, FNFR-63), cost per merged card is reported weekly (FNFR-53), and the sponsor sees all orgs side by side (FBR-62). A request that looks like an open one is flagged and linked and not filed twice (FBR-14). Goal metrics G1 to G8 are reported.
  5. Marketing and data hygiene run on schedule: each org with a public site gets a weekly content-calendar draft and a monthly SEO check, and drafts follow the org's brand voice and pass the copy check (FBR-32, FBR-33). Run transcripts and logs purge after 90 days while audit entries are kept 2 years, and one person's data can be exported or deleted within 30 days (FNFR-42, FNFR-43).
**Plans**: TBD
**UI hint**: yes

> Notes: D6 is resolved (27 Nov 2026), and each adopter makes the second-org choice in its own docs. FBR-62 is F3 and is last, so it is the first item to slip if scope has to move; deferring it needs a docs change first. The scoring pipeline is currently never called (`docs/RENAME-PLAN.md` §8.1.6). FBR-64 option B (a long-lived key per agent) has no requirement ID. It breaks the short-lived, person-present rule of FADR-09 §5, so the owner decides in `docs/` first (scope, hashing, rotation, revocation, audit). Without that decision it stays an idea, not planned work. ZITADEL's own pattern for unattended agents is a Service User with a private key JWT; evaluate it before building a key of our own (FADR-09 §5).

**Built so far (18 Dec 2026):** every routine type now starts its agent, and the monthly SEO review starts the SEO crew (PR #23, part of FBR-32). Scoring is still never called (§8.1.6).

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7. Phases 1 and 2 have no dependency on each other and can run in parallel.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Gate G1: Pilot, Spike and Open Decisions | 0/TBD | Partly decided (option C) | - |
| 2. Verified Baseline: CI, Pins and Green Suites | 6/6 | Complete | 2026-12-07 |
| 3. Agent Run Engine | 0/TBD | Largely built without plans; criteria not verified | - |
| 4. Trust: Tenant Isolation, Human-Only Gates, Accountable Agents | 0/TBD | Partly built without plans; criteria not verified | - |
| 5. Request to Launch, End to End | 0/TBD | Flow built without plans; criteria not verified | - |
| 6. Production Deployment and Operations | 0/TBD | Not started | - |
| 7. Second Org, Governance and Visibility | 0/TBD | Not started | - |

## Delivery-plan boxes and where they land

Source: `docs/03-DELIVERY-PLAN.md` §8. A box is ticked in docs only when its check passes, with the commit SHA; this roadmap does not tick them.

| Box | State in docs | Roadmap phase |
|-----|---------------|---------------|
| 1.3 pilot results, 1.4 adapter spike, 1.5 Gate G1 | 1.3 withdrawn, 1.4 open, 1.5 partial | Phase 1 |
| 2.1 principals, orgs, activity | Ticked | Phase 4 (re-verify), Phase 3 (agent principals) |
| 2.2 GitHub App, card mirror, intake | Ticked | Phase 5 (re-verify), Phase 3 (run token) |
| 2.3 workers, queue, adapter runs, cost | Ticked, known gaps | Phase 3 (and Phase 4 for FBR-46, 47, 48) |
| 2.4 approvals, inbox | Ticked | Phase 5 |
| 2.5 budgets, routines, pause/stop | Ticked, known gaps | Phase 3 (Friday summary in Phase 5) |
| 2.6 hardening, RBAC, a11y, mobile | Ticked | Phase 4 (RBAC, injection), Phase 5 (a11y, mobile, perf) |
| 3.1 crews scaffold | Ticked, dispatch is a stub | Phase 5 |
| 3.2 production deploy files | Partial (compose done) | Phase 6 |
| 3.3 marketing routines, 3.4 performance metrics | Ticked | Phase 7 (re-verify) |
| 4.0, 4.0b | Ticked | Built on in Phases 5 and 7 |
| 4.1 production deploy | Unticked | Phase 6 |
| 4.2 second-org onboarding | Unticked | Phase 7 |
| 4.3 governance | Unticked | Phase 7 (CI part pulled into Phase 2) |

## Gap ledger (docs/RENAME-PLAN.md §8, treated as open until verified)

"Fixed" means `docs/RENAME-PLAN.md` §8 records the fix and a test covers it; it is still re-checked when its phase closes. Updated 18 Dec 2026.

| Gap | State | Phase |
|-----|-------|-------|
| 8.1.1 `claimNextRun` reads the node-postgres row shape | Fixed: postgres-js shape, tested in `queue-claim.test.ts` (PR #6) | 3 |
| 8.1.2 admission counts the run itself; refused runs are cancelled, not re-queued | Fixed: one lock, the run stays queued with its reason (PR #6) | 3 |
| 8.1.3 `agents` and `principals` are separate tables; routine foreign keys break | Fixed 16 Dec 2026: a hired agent is a member (PR #12, migration `0014`) | 3 |
| 8.1.4 runs use an empty temp dir; cost 0 on the `claude -p` fallback; budgets never accrue | Mostly fixed: a clone of the card's repo in a container, cost from `claude -p` (PR #6). Open: crew runs and stopped runs record no cost | 3 |
| 8.1.5 HMAC canonical JSON differs (non-ASCII), no nonce store, subject unsigned | Fixed 11 and 16 Dec 2026 (PR #14) | 5 |
| 8.1.6 crew dispatch stub, poll sync never called | Fixed (PR #6, PR #18) | 5 |
| 8.1.6 scoring never called | Open | 7 |
| 8.2.1 audit log append-only by convention; REVOKE commented out | `activity` locked by a trigger (PR #9). Open: `approval_requests`, separate application role (needs D4) | 4 |
| 8.2.2 org middleware returns 200 `_degraded` when membership lookup fails | Fixed 16 Dec 2026: 503 (PR #9) | 4 |
| 8.2.3 webhook returns 200 on internal errors after verification | Fixed 16 Dec 2026: 500, safe to send again (PR #9); GitHub does not resend by itself, the poll sync catches up | 5 |
| 8.2.4 merge-gate approval accepts `done` from any writer | Mostly fixed (PR #5, PR #27). Open: a `done` a script writes with a person's login | 4 |
| 8.2.5 guard hooks fail open; no isolation (record decision); OPA never evaluated | Console runs: container and closed network. Open: CLI lanes, the decision, OPA | 4 (decision), 7 (OPA) |
| 8.2.6 `lane.sh` Codex backend sets `network.enabled=true` | Partly: `codex.network_domains` limits hosts if a board sets it (PR #27); not run against a real Codex | 4 |
| 8.2.7 lane agents can merge, approve or publish | Fixed for Claude Code lanes (PR #27). Open: Codex and OpenCode lanes run no hooks | 4 |
| 8.3.1 two drifting copies of lane glue | Fixed 16 Dec 2026 (PR #11): one source, or a test that the pair is equal | 4 |
| 8.3.2 default model IDs hardcoded | Open: `claude-sonnet-4-6` in `schema.ts`, the hire route and five crews | 3 |
| 8.3.3 adapter package not in `package.json`; `spike/adapter` pending | Open | 1 (decide), 3 (implement or remove) |
| 8.3.4 no CI | Fixed (Phase 2); branch rules still do not require it | 2 |
| 8.3.8 fresh ZITADEL init, run-trigger to crews unverified | Open | 6, 5 |
| 8.3.9 `factory-rules` and `factory-copy-review` loaded by no lane | Fixed 16 Dec 2026 (PR #17). Open: QA preamble contradictions | 4 |

## Open doc fixes (listed, not done)

`docs/` decides, so each fix is made in `docs/` and then checked with the ID-resolution command in `CLAUDE.md`.

| Fix | Where | Closes in | State (18 Dec 2026) |
|-----|-------|-----------|---------------------|
| Revise FRN-03 so the locale rule covers launch drafts, marketing content, SEO findings and summaries, not specs (owner resolution 2026-12-01) | `docs/01-BRD.md` §8 | Phase 5 | Open: the row still lists specs |
| Clarify the register's "Pinned version" column: versions are floors, exact pins live in committed lockfiles; reconcile the crewAI floor with `crews/requirements.txt` | `docs/08-TECHNOLOGY-REGISTER.md` | Phase 2 | Done |
| Replace the stale session-cookie text (base64 JSON with `idToken` and `accessToken`) with the sealed, identity-only cookie; the role name "CTO" in this file and `docs/10-WORKFLOW.md` is not defined in the BRD | `docs/06-ARCHITECTURE.md` §3 | Phase 4 | Open: both still there |
| Correct the Option A and Option C labels to match `docs/03-DELIVERY-PLAN.md` §2 before anyone fills the file in | `docs/phase1-results.md` | Phase 1 | Done with the Gate G1 record (16 Dec 2026) |

---
*Roadmap created: 2026-12-01. Refreshed: 2026-12-18 from `main` at `a352535`.*

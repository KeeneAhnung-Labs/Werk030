# Phase 3: Agent Run Engine - Context

**Gathered:** 2026-12-19
**Status:** Ready for planning
**Source:** Owner decision in session ("Plan Phase 3 checks"), `ROADMAP.md` Phase 3 "Built so far", `docs/RENAME-PLAN.md` §8

<domain>
## Phase Boundary

The Phase 3 code was built 16 to 18 Dec 2026 without GSD plans (PRs #6, #10, #12, #15, #18, #25). This phase is now
**verification first**: each of the five success criteria in `ROADMAP.md` Phase 3 is checked against `main` with
evidence (a test that runs, a command and its output, or a file and line), and only the gaps the checks find are closed.
It does not rebuild what exists.

</domain>

<decisions>
## Implementation Decisions

### Verification mode
- Every success criterion, and every requirement ID of the phase, gets a check task whose acceptance is evidence:
  a named test file that passes, a command with its expected output, or a source assertion at a file path.
- Evidence goes into `03-VERIFICATION.md` in this folder, one row per criterion clause: clause, requirement IDs,
  evidence, result (pass / gap / blocked), commit SHA.
- A clause is "pass" only when its evidence was produced on this branch's code. Reading `ROADMAP.md` or a PR title
  is not evidence.
- Delivery-plan §8 boxes (2.3, 2.5) and `docs/RENAME-PLAN.md` §8.1 rows are ticked or updated only after their
  check passes, with the commit SHA (`CLAUDE.md` rule).

### Gaps in scope (close them in this phase, each with a test)
- Cost for every run kind (`docs/RENAME-PLAN.md` §8.1.4, FBR-50, FNFR-50): crew runs, stopped runs and a lost
  (requeued) attempt's spend are recorded and passed to `recordBudgetSpend`.
- Default model IDs move from code to config (§8.3.2): `claude-sonnet-4-6` appears in `console/server/db/schema.ts`,
  the hire route and five crews.
- Commit author names the agent, not a generic `Agent` (FNFR-39), keeping the `Factory-Run: <run_id>` trailer.
- The 3-bounce cap on a card that keeps failing QA, handed to a human with its history (FBR-25, FNFR-25), if the
  check confirms it is missing.
- A schedule tick or webhook delivered twice creates one task (FBR-41, FNFR-22), if the check finds it is not so.
- The weekly spend-by-model report with the Opus share (FNFR-52), if the check finds it missing.
- Pause or stop at agent, org and instance scope in one action (FBR-44, FBR-26), if the check finds a scope missing.
- The 60 s wake p95 (FBR-43, FNFR-11): measure with a test; fix only if it fails.

### Needs a person or a live system (checkpoint tasks, `autonomous: false`)
- Anything against real GitHub or a real model, and the FNFR-07 peak-RAM baseline from a real 2-card wave.
  D5 (model access) is still open, so these tasks record what is needed and stop; they do not block the
  offline checks.
- `kill -9` of the workers mid-run (FNFR-21) may run locally against Docker with a stubbed model.

### Deferred (not in these plans)
- The adapter decision and its contract test (Phase 1 box 1.4, §8.3.3, FNFR-37): the execution path stays
  `claude -p` in a container until Gate G1 decides.
- FBR-64 slices that are new builds: the local-session run (`runs.source`, a run token with `run_id`) and merged
  wakes. They get their own plan after this verification.

### Claude's Discretion
- How to split checks into plans and waves; group by criterion or by code area as fits.
- Test names and fixtures, following the existing suites in `console/tests/` and `console/tests/integration/`.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

- `.planning/ROADMAP.md` — Phase 3 goal, success criteria, "Built so far" notes, gap ledger
- `.planning/REQUIREMENTS.md` — Phase 3 requirement rows
- `docs/RENAME-PLAN.md` §8 — known gaps (8.1.x, 8.3.x)
- `docs/03-DELIVERY-PLAN.md` §8 — progress boxes 2.3, 2.5
- `docs/01-BRD.md`, `docs/02-NFR.md` — the FBR, FNFR and FRN definitions
- `AGENTS.md` — hard rules (caps, budget hard stop, append-only audit, 500-line files, migrations via `db:generate`)
- `console/workers/queue.ts`, `console/workers/sandbox.ts`, `console/server/db/schema.ts` — run engine code
- `console/tests/integration/queue-claim.test.ts`, `run-queue.test.ts`, `sandbox.test.ts`, `budget.test.ts` — existing evidence

</canonical_refs>

<specifics>
## Specific Ideas

- Lane: schema changes (cost columns, config tables) are red lane and say so in their plan; test-only and doc
  changes are green.
- Each writing executor gets its own worktree and files no other executor touches (`CLAUDE.md`).
- Verify commands per plan: `bash tests/run-safety.sh`, `cd console && bun test tests`, and the integration suite
  where Docker is needed.

</specifics>

<deferred>
## Deferred Ideas

- Adapter spike and contract test (Phase 1).
- FBR-64 local-session run and merged wakes (own plan after verification).

</deferred>

---

*Phase: 03-agent-run-engine*
*Context gathered: 2026-12-19 from the owner's request to plan Phase 3 checks*

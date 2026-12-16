---
gsd_state_version: '1.0'
status: planning
progress:
  total_phases: 7
  completed_phases: 1
  total_plans: 6
  completed_plans: 6
  percent: 14
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-01)

**Core value:** A team's people set goals and approve, and agents do the work, within a budget and with every step on the record.
**Current focus:** Phase 1: Gate G1: Pilot, Spike and Open Decisions

## Current Position

Phase: 1 of 7 (Gate G1: Pilot, Spike and Open Decisions)
Plan: 0 of TBD in current phase
Status: Ready to plan
Last activity: 2026-12-01 — Roadmap, requirements and state created from the 10-doc ingest; 112 of 112 requirements mapped

Progress: [█░░░░░░░░░] 14%

### Phase 2: Verified Baseline (complete, 7 Dec 2026)

All six plans are done and `main` at `1062925` is green on all three jobs (CI run of 7 Dec 2026). The owner closed the phase with one exception: success criterion 5 (the benchmark fails above 10 ms) holds on Linux only.

The 30 Nov baseline, item by item:

| Was | Now |
|---|---|
| `test-release` failing | Green: `.github/scripts/publish-release.sh` written |
| Playwright specs loaded by `bun test` | Renamed to `*.e2e.ts`. CI does not run Playwright |
| crews: 7 `ruff` errors, no tests collected | `ruff` clean, 8 tests. They mock crewAI, and the image was built locally only |

Accepted, with the owner's decision:

- `bun audit` fails on high and above only (owner, 7 Dec 2026). No audit or gitleaks finding is ignored.
- FNFR-71 is a ratchet (owner, 6 Dec 2026): 37 cross-module writes are allowlisted.

Waiting for the owner's decision (merged, but not decided on the record):

- Hosted macOS misses the FNFR-01 target (p95 16 ms against 10 ms). CI allows 20 ms there and gives the bench three attempts.
- `croner` is in `main` while its register row says "Pending owner".
- The file-size test exempts the generated drizzle snapshots.
- Branch rules do not require CI. PR #12 and PR #14 merged before their macOS jobs had finished.

## Performance Metrics

**Velocity:**
- Total plans completed: 6
- Average duration: n/a
- Total execution time: 0.0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 2 | 6 | n/a | n/a |

**Recent Trend:**
- Last 5 plans: none
- Trend: n/a

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table; the locked ADR-class set is in its `<decisions>` block.
Recent decisions affecting current work:

- [Ingest]: FADR-01 to FADR-08 are locked by the owner's manifest override, but the source plan's status is "draft, pending the owner's review". FADR-01 was confirmed at Gate G1 on 16 Dec 2026 without the D3 pilot, so its flip condition was never evaluated.
- [Ingest]: Spec content stays English; FRN-03's wording in `docs/01-BRD.md` is pending revision. Plan to the English rule.
- [Ingest]: Register versions are floors and exact pins live in committed lockfiles. `console`, `factory-cli` and `crews` lockfiles are committed.
- [Ingest]: `docs/RENAME-PLAN.md` §8 gaps are current-state facts. Boxes 2.3, 2.5 and 3.1 in `docs/03-DELIVERY-PLAN.md` §8 are not proof that those paths work.
- [Roadmap]: 7 phases. The CI part of box 4.3 is pulled forward to Phase 2. This is a planning decision and awaits the owner's review.

### Pending Todos

Open doc fixes (listed, not done; `docs/` decides, so edit there and run the ID-resolution check in `CLAUDE.md`):

- Revise FRN-03 in `docs/01-BRD.md` §8 so the locale rule excludes specs (closes in Phase 5).
- Replace the stale session-cookie text in `docs/06-ARCHITECTURE.md` §3 (Phase 4).

Open owner actions:

- Run the adapter spike (box 1.4) and answer D2 and D5 (rest of box 1.5).
- Decide the four Phase 2 items under Current Position.

### Blockers/Concerns

- **D2 and D5 open** (Phase 1). D3 and the Gate G1 option were decided on 16 Dec 2026: option C. D2 blocks FBR-10, FBR-13, FBR-22; D5 blocks FBR-40, FBR-50 and FNFR-44.
- **FBR-64 placed** (D7 decided 6 Dec 2026, option A). Its slices sit in Phases 3, 4, 5 and 7 (`ROADMAP.md`). Before Phase 4 starts, check that ZITADEL supports the device authorization grant (for `factory login`); ZITADEL's agent-identity help article does not mention it. The merged FBR-64 spike code (PR #9, red-lane) is owed a second-person review in Phase 4. A long-lived agent key (option B) has no requirement ID and needs a decision in `docs/` before any work.
- **D1 decided** 16 Dec 2026: the owner or an engineer manages budgets in the console.
- **D4 open** (owner): production host; needed before Phase 6.
- **Run path unverified.** Everything in `docs/RENAME-PLAN.md` §8.1 and §8.2 is reported from reading the code, not from running it. Phase 3 and Phase 4 start by reproducing each gap.
- **FNFR-02 scope.** Finishing the Rust port of the Python lane scripts (`approval.py`, `collect-state.py` and similar) is mapped to Phase 4 and may be large; confirm scope when planning Phase 4.
- **No `.planning/config.json`.** Defaults applied: granularity standard, sequential phase IDs. Seven phases is above the usual 4 to 6.
- **Targets marked "(proposed)"** in the BRD and NFR still await the owner's confirmation; FNFR-07's baseline is pending.
- Baseline at 7 Dec 2026, local run with `main` at `1062925`: safety suite 64 of 64, `cargo test` 84 of 84, `bun test tests` 106 pass with 0 fails. A step passes only if all stay green.

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-07
Stopped at: Phase 2 closed. Next: D2, D5 and the adapter spike (rest of Phase 1), and the four Phase 2 decisions under Current Position
Resume file: None

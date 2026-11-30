# Roadmap: Werk030 — Milestone 1 (Discovery)

## Overview

Milestone 1 applies the brief's discovery method (`.planning/BRIEF-3.md` §23, phases A–E) to the BRD
product and the existing code. It changes `docs/` only, never product code. The journey: first settle
what the product is (BRD checked against jobs to be done, positioning, non-goals), then record what
the code actually is (architecture as built, gap analysis), then compare the technical options from
primary sources, then use all three to model failures, threats and governance, and finally turn the
findings into the M2 scope, test and CI strategy, and a start-to-running dev guide. M1 ends when
`docs/` describe what the code is and the M2 scope is decided and traceable.

## Constraints for every phase

- **M1 changes `docs/` only.** No product code, no GitHub writes outside this repo.
- **`docs/` is the source of truth.** `.planning/` cites FBR/FNFR/FRN/FADR IDs; a new requirement or
  decision gets its ID in `docs/` first, then a reference here. Never renumber or delete an ID.
- **Docs hygiene (DOCS-01)** is checked at the close of every phase: the ID check in `CLAUDE.md`
  prints nothing, no file is over 500 lines, no company or product name appears, and `CLAUDE.md`,
  `AGENTS.md` and `docs/00-README.md` list any new doc. The requirement itself is mapped to Phase 5.
- **Agents:** at most 1–2 Opus subagents at a time; each writing agent gets its own files that no
  other agent touches.
- The owner reviews every change to `docs/`.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [ ] **Phase 1: Product Discovery** - BRD checked against jobs to be done, positioning and non-goals; decisions D2, D3, D5 current; landscape of comparable factories
- [ ] **Phase 2: Architecture as Built and Gap Analysis** - `docs/` match the code; every hard rule and MVP requirement has a status in code
- [ ] **Phase 3: Technical Research** - Six primary-source comparisons with an M2 and an M3 recommendation each
- [ ] **Phase 4: Failure Modes, Security and Governance** - Run-path failure analysis, threat model, permission, isolation, audit and prompt-injection strategy
- [ ] **Phase 5: Implementation Strategy and M2 Scope** - Test and CI design, clone-to-running dev guide, and the M2 scope ready for `/gsd-new-milestone`

## Phase Details

### Phase 1: Product Discovery
**Goal**: The owner can read the BRD's problem, roles, goals and scope checked against jobs to be done, positioning and non-goals, with every gap closed or declined and the open decisions current.
**Depends on**: Nothing (first phase)
**Requirements**: PROD-01, PROD-02, PROD-03
**Success Criteria** (what must be TRUE):
  1. In `docs/01-BRD.md`, the problem (§2), roles (§4), goals (§5) and scope (§6) each show the result of the check against jobs to be done, positioning and non-goals, and every gap is either a new or revised FBR ID or a line recorded as out of scope with a reason (PROD-01).
  2. `docs/01-BRD.md` §9 shows D2 resolved (console only, 1 Dec 2026) and, for D3 and D5, what M2 and what M3 each need from the decision (PROD-02).
  3. `docs/11-DISCOVERY.md` has a landscape section on comparable agent software factories and what Werk030 does differently, and every claim in it links a source or is marked as an assumption (PROD-03).
  4. The docs hygiene check passes for this phase's changes (DOCS-01 check; IDs resolve, files under 500 lines, no company or product names, new docs listed).
**Plans**: TBD

### Phase 2: Architecture as Built and Gap Analysis
**Goal**: The owner can read `docs/` and know what the code is today, and every AGENTS.md hard rule and MVP requirement has a known status in code.
**Depends on**: Phase 1 (the gap analysis checks the MVP FBRs as revised there)
**Requirements**: ARCH-01, ARCH-02, ARCH-03, ARCH-04, IMPL-01
**Success Criteria** (what must be TRUE):
  1. `docs/06-ARCHITECTURE.md` has system context and container views that match the code, and every mismatch in `.planning/codebase/` (STACK, ARCHITECTURE) is either fixed in `docs/` or listed as M2 work (ARCH-01).
  2. The docs name each bounded context with the module that owns it and the home (GitHub or Postgres) of every entity, consistent with FRN-01; they also give the task and run state model (states, transitions, who triggers each) and the event model (NATS subjects, payloads, signing), with `dispatchToCrew()`, `syncOrg()` and `factory.crew.marketing-seo` marked as unwired (ARCH-02, ARCH-03).
  3. Every undocumented decision the codebase map found is an FADR in `docs/03-DELIVERY-PLAN.md` §4 marked proposed or accepted, and `AGENTS.md` no longer cites `signedProxyHeaders` or `factory-cli/src/cmd/run.rs` as if they exist (ARCH-04).
  4. `docs/13-GAP-ANALYSIS.md` lists every AGENTS.md hard rule and every MVP FBR with its status (works, partial or missing) and evidence as file:line or a test (IMPL-01).
  5. The docs hygiene check passes for this phase's changes (DOCS-01 check; `docs/03-DELIVERY-PLAN.md` is near the 500-line limit and is split before it crosses).
**Plans**: TBD

### Phase 3: Technical Research
**Goal**: The owner can choose M2 and M3 options from compared primary-source evidence, with each follow-on decision proposed as an FADR.
**Depends on**: Phase 2 (options are compared against the architecture as built); D3 and D5 status from Phase 1
**Requirements**: RSCH-01, RSCH-02, RSCH-03, RSCH-04, RSCH-05, RSCH-06
**Success Criteria** (what must be TRUE):
  1. `docs/research/` has a file comparing agent runtime integration (`claude -p`, the Paperclip adapter package, the Claude Agent SDK, MCP) against FADR-05, D3 and D5, and a file comparing the Postgres queue with a NATS nudge (FADR-03) against durable workflow engines on idempotency, retries, timeouts, dead letters, cancellation and waiting for human approval (RSCH-01, RSCH-02).
  2. `docs/research/` has a file comparing execution isolation on a developer Mac and a Linux host (worktree, rootless containers, sandbox runtimes, microVMs, with egress control and resource limits), and a file comparing OPA at runtime with checks in code for the AGENTS.md rules and plan 4.3 (RSCH-03, RSCH-04).
  3. `docs/research/` has a file reviewing the GitHub App integration (token scope and lifetime, webhook signature and idempotency, rate limits, what GitHub Free does and doesn't protect, risk R10) and a file choosing supply-chain controls for Rust, Bun, Python and shell sized to the M2 CI (RSCH-05, RSCH-06).
  4. Every research file gives a recommendation for M2 and one for M3, separates verified facts, assumptions, recommendations and open questions, cites primary sources, and each decision that follows is a proposed FADR in `docs/03-DELIVERY-PLAN.md` §4 with its ID defined there first.
  5. The docs hygiene check passes for this phase's changes (DOCS-01 check).
**Plans**: TBD

### Phase 4: Failure Modes, Security and Governance
**Goal**: The owner can see what can go wrong on the run path, what contains it, who can stop it, and which risks are accepted by whom.
**Depends on**: Phase 2 (architecture, state model and gap analysis feed the model), Phase 3 (research informs isolation, policy and signing decisions)
**Requirements**: ARCH-05, SEC-01, SEC-02, SEC-03, SEC-04, SEC-05
**Success Criteria** (what must be TRUE):
  1. The docs hold a failure-mode analysis of the run path covering worker crash mid-run, NATS down, crews down, GitHub rate limit and budget hard stop mid-run (FRN-05), each with the expected behaviour and whether the code does it today (ARCH-05).
  2. `docs/12-THREAT-MODEL.md` draws the trust boundaries between console, workers, crews, lanes, the GitHub App and agent runs, and maps every threat to an existing control, an M2 fix, or an accepted risk with an owner (SEC-01).
  3. The docs state what each agent role (BRD §4.2) may do and where that is enforced (FBR-54, FRN-08), specify the M2 fixes (owner check on agent edits, tenant-scope audit of every route), and decide the M2 and M3 execution isolation and credential strategy, including how the owner stops everything in one action (FBR-44) (SEC-02, SEC-03).
  4. The docs specify how the activity log becomes append-only in the database (FNFR-38), how evidence links to each action (FBR-52) and how worker→crews signing becomes canonical (FNFR-34), and review prompt-injection defences (FRN-06, FNFR-35) for the lanes, crews and intake, with gaps listed as M2 work (SEC-04, SEC-05).
  5. The docs hygiene check passes for this phase's changes (DOCS-01 check).
**Plans**: TBD

### Phase 5: Implementation Strategy and M2 Scope
**Goal**: The owner can start M2 with a decided scope, a test and CI design, and a docs-only route from a fresh clone to a running system, and M1's docs pass the hygiene check as a whole.
**Depends on**: Phase 4 (the scope draws on every earlier finding; CI design uses RSCH-06)
**Requirements**: IMPL-02, IMPL-03, IMPL-04, DOCS-01
**Success Criteria** (what must be TRUE):
  1. The docs state which test suites run where, how Playwright specs stay out of `bun test`, how crews gets real tests, and the GitHub Actions design M2 builds (IMPL-02).
  2. Following only the docs from a fresh clone (docker compose, ZITADEL init, migrations) reaches a running console, workers and crews, and every step that failed is fixed in the docs or listed as M2 work (IMPL-03).
  3. The M2 scope is ready for `/gsd-new-milestone`: each M2 requirement has an ID in `docs/` with acceptance criteria and cites the FBR/FNFR/FADR it rests on, and the scope includes the end-to-end flow, CI and the four security fixes (IMPL-04).
  4. Across all of `docs/`, the ID check in `CLAUDE.md` prints nothing, no file is over 500 lines, no company or product name appears, `CLAUDE.md`, `AGENTS.md` and `docs/00-README.md` list every new doc, and nothing outside `docs/` and `.planning/` changed in M1 (DOCS-01).
**Plans**: TBD

## Later milestones

Not phases in this roadmap; they get their own roadmaps after M1. Requirement detail is in
`.planning/REQUIREMENTS.md` (v2) and `.planning/PROJECT.md` (Milestones); their IDs move into `docs/`
during Phase 5 (IMPL-04).

- **M2 — Works end to end:** E2E-01, E2E-02, E2E-03, CI-01, SECF-01, SECF-02, SECF-03, SECF-04
- **M3 — Production and second org:** PRD-01, ORG-01, GOV-01

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Product Discovery | 0/TBD | Not started | - |
| 2. Architecture as Built and Gap Analysis | 0/TBD | Not started | - |
| 3. Technical Research | 0/TBD | Not started | - |
| 4. Failure Modes, Security and Governance | 0/TBD | Not started | - |
| 5. Implementation Strategy and M2 Scope | 0/TBD | Not started | - |

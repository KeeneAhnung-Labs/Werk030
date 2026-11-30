# Requirements: Werk030 — Milestone 1 (Discovery)

**Defined:** 2026-12-01
**Core Value:** Nothing merges without proof, nothing leaves the team without a human, and every agent action is attributable and paid for.

These are discovery deliverables, not product features: M1 changes `docs/`, not code. Each
requirement names the `docs/` file it updates and the stable IDs it rests on. Product requirements
(FBR, FNFR) and decisions (FADR) that discovery creates get their IDs in `docs/` first; these REQ IDs
only track the discovery work. Method and lenses: `.planning/BRIEF.md` … `BRIEF-3.md` (§23 phases A–E).
The owner (human role) reviews every change to `docs/`.

## v1 Requirements (Milestone 1)

### Product discovery (brief §23 phase A)

- [ ] **PROD-01**: The owner can read the BRD's problem (§2), roles (§4), goals (§5) and scope (§6) checked against jobs to be done, positioning and non-goals, with every gap either revised in `docs/01-BRD.md` (new or revised FBR IDs) or recorded as out of scope with a reason
- [ ] **PROD-02**: The BRD's pending decisions (§9) show current status: D2 resolved (console only, 1 Dec 2026), and D3 and D5 each with what M2 and M3 need from them
- [ ] **PROD-03**: The owner can read a short landscape of comparable agent software factories and what Werk030 does differently, with sources (new section in `docs/11-DISCOVERY.md`)

### Technical research (brief §23 phase B)

Each research item compares options from primary sources, gives a recommendation for M2 and for M3,
and proposes FADRs where a decision follows. Output: `docs/research/<topic>.md`, one file per item.

- [ ] **RSCH-01**: Agent runtime integration compared — `claude -p`, the Paperclip adapter package, the Claude Agent SDK, and MCP for tool access — against FADR-05, D3 and D5
- [ ] **RSCH-02**: Run durability compared — the Postgres queue with a NATS nudge (FADR-03) against durable workflow engines — on idempotency, retries, timeouts, dead letters, cancellation and waiting for human approval
- [ ] **RSCH-03**: Execution isolation compared for a developer Mac and a Linux host — git worktree, rootless containers, sandbox runtimes, microVMs — including network egress control and resource limits
- [ ] **RSCH-04**: Policy enforcement compared — evaluating the existing OPA policies at runtime against checks in code — for the rules in AGENTS.md and plan 4.3
- [ ] **RSCH-05**: GitHub App integration reviewed — token scope and lifetime (FADR-06, FNFR-33), webhook signature and idempotency, rate limits, and what GitHub Free does and doesn't protect (risk R10)
- [ ] **RSCH-06**: Supply-chain controls chosen for the four toolchains (Rust, Bun, Python, shell) — dependency and secret scanning, SBOM, signing and provenance — sized to fit the M2 CI

### Architecture (brief §23 phase C)

- [ ] **ARCH-01**: `docs/06-ARCHITECTURE.md` matches the code: system context and container views, and every mismatch in `.planning/codebase/` (STACK, ARCHITECTURE) either fixed in `docs/` or listed as M2 work
- [ ] **ARCH-02**: The domain is mapped onto the modular monolith: bounded contexts, the module that owns each, and the home of every entity (FRN-01, plan §3.2)
- [ ] **ARCH-03**: The task and run state model (states, transitions, who triggers each) and the event model (NATS subjects, payloads, signing) are documented, including the unwired paths (`dispatchToCrew()`, `syncOrg()`, `factory.crew.marketing-seo`)
- [ ] **ARCH-04**: Every undocumented decision the codebase map found is an FADR in `docs/03-DELIVERY-PLAN.md` §4, marked proposed or accepted, and AGENTS.md no longer cites code that doesn't exist (`signedProxyHeaders`, `factory-cli/src/cmd/run.rs`)
- [ ] **ARCH-05**: A failure-mode analysis covers the run path — worker crash mid-run, NATS down, crews down, GitHub rate limit, budget hard stop mid-run (FRN-05) — with the expected behaviour and whether the code does it today

### Security and governance (brief §23 phase D)

- [ ] **SEC-01**: A threat model (`docs/12-THREAT-MODEL.md`) draws the trust boundaries between console, workers, crews, lanes, the GitHub App and agent runs, and maps every threat to an existing control, an M2 fix, or an accepted risk with an owner
- [ ] **SEC-02**: The agent permission model states what each agent role (BRD §4.2) may do and where that is enforced (FBR-54, FRN-08), and specifies the M2 fixes: owner check on agent edits, tenant-scope audit of every route
- [ ] **SEC-03**: The execution isolation and credential strategy is decided for M2 and M3: what runs where, which credentials an agent run can reach (GitHub App tokens, model access, secrets), and how the owner stops everything in one action (FBR-44)
- [ ] **SEC-04**: The audit and evidence strategy specifies how the activity log becomes append-only in the database (FNFR-38), how evidence links to each action (FBR-52), and how worker→crews signing becomes canonical (FNFR-34)
- [ ] **SEC-05**: Prompt-injection defences (FRN-06, FNFR-35) are reviewed for the lanes, the crews and the intake forms, with gaps listed as M2 work

### Implementation strategy (brief §23 phase E)

- [ ] **IMPL-01**: A gap analysis (`docs/13-GAP-ANALYSIS.md`) lists every AGENTS.md hard rule and every MVP FBR with its status in code — works, partial or missing — and the evidence (file:line or test)
- [ ] **IMPL-02**: The testing and CI strategy is written: which suites run where, how Playwright specs stay out of `bun test`, how crews gets real tests, and the GitHub Actions design M2 builds
- [ ] **IMPL-03**: A fresh clone reaches a running console, workers and crews by following the docs alone (docker compose, ZITADEL init, migrations), and every step that failed is fixed in the docs or listed as M2 work
- [ ] **IMPL-04**: The M2 scope is ready for `/gsd-new-milestone`: its requirements carry IDs in `docs/` and acceptance criteria, and it includes the end-to-end flow, CI and the four security fixes

### Docs hygiene (applies to every phase)

- [ ] **DOCS-01**: After each phase, every cited FBR/FNFR/FRN/FADR ID resolves (the check in `CLAUDE.md`), no file is over 500 lines, no company or product name appears, and `CLAUDE.md`, `AGENTS.md` and `docs/00-README.md` list any new doc

## v2 Requirements (later milestones)

Tracked here so they aren't lost; each gets IDs in `docs/` during M1 (IMPL-04) or later.

### Milestone 2: works end to end

- **E2E-01**: A business request filed in the console becomes proposed cards, the approver approves them, the lanes build, test and review them into a merged PR on the owner-created sandbox repo, and launch drafts appear (plan §3.4; FBR-10, 12, 13, 20, 30)
- **E2E-02**: The worker loop dispatches crew runs and syncs GitHub; refused runs go back to the queue; cost accrues per run (FBR-41, 43, 50; FNFR-08)
- **E2E-03**: Runs execute through local `claude -p`; the dead Paperclip adapter import is removed
- **CI-01**: GitHub Actions runs the safety suite, `cargo test`, the console tests and the crews checks on every push, once a remote exists
- **SECF-01**: Only the owner can change an agent's model, budget or permissions (FBR-47, FBR-54)
- **SECF-02**: Worker→crews signatures use canonical JSON at every depth, and the worker refuses to start without the secret (FNFR-34)
- **SECF-03**: The database rejects UPDATE and DELETE on the activity table (FNFR-38)
- **SECF-04**: Every org-scoped route filters by `org_id` and checks membership, proven by a test per route (FBR-01)

### Milestone 3: production and second org

- **PRD-01**: Production host with TLS, runbook, daily off-machine backups and a restore drill (plan 4.1; FNFR-23, 62)
- **ORG-01**: A second org runs one spec run end to end (plan 4.2)
- **GOV-01**: OPA evaluated at runtime, scoring pipeline, lessons register (plan 4.3)

## Out of Scope

| Item | Reason |
|---|---|
| Code changes in M1 | Discovery before implementation (brief §23); fixes are M2 |
| The brief's agent-agnostic product vision (OMP, OpenCode adapters; GitHub as a replaceable provider) | The owner kept the BRD as the vision (1 Dec 2026); BRD §6 limits runtimes; FRN-01 keeps GitHub as the card source |
| A vector database or RAG pipeline | Brief §12: not without demonstrated need; nothing in the BRD needs it |
| Splitting the monolith into services | Brief §22 and FADR-02: no microservices without demonstrated need |
| Naming an organisation or its projects | Repo rule (CLAUDE.md) |
| Running or installing the Paperclip server | AGENTS.md rule 13 |
| CRM, billing, support, external publishing by agents, chat connectors, hosting for other teams | BRD §6 |

## Traceability

Which phase covers which requirement. Phases are in `.planning/ROADMAP.md`.

| Requirement | Phase | Status |
|---|---|---|
| PROD-01 | Phase 1 | Pending |
| PROD-02 | Phase 1 | Pending |
| PROD-03 | Phase 1 | Pending |
| RSCH-01 | Phase 3 | Pending |
| RSCH-02 | Phase 3 | Pending |
| RSCH-03 | Phase 3 | Pending |
| RSCH-04 | Phase 3 | Pending |
| RSCH-05 | Phase 3 | Pending |
| RSCH-06 | Phase 3 | Pending |
| ARCH-01 | Phase 2 | Pending |
| ARCH-02 | Phase 2 | Pending |
| ARCH-03 | Phase 2 | Pending |
| ARCH-04 | Phase 2 | Pending |
| ARCH-05 | Phase 4 | Pending |
| SEC-01 | Phase 4 | Pending |
| SEC-02 | Phase 4 | Pending |
| SEC-03 | Phase 4 | Pending |
| SEC-04 | Phase 4 | Pending |
| SEC-05 | Phase 4 | Pending |
| IMPL-01 | Phase 2 | Pending |
| IMPL-02 | Phase 5 | Pending |
| IMPL-03 | Phase 5 | Pending |
| IMPL-04 | Phase 5 | Pending |
| DOCS-01 | Phase 5 | Pending |

**Coverage:**
- v1 requirements: 24 total
- Mapped to phases: 24 (Phase 1: 3, Phase 2: 5, Phase 3: 6, Phase 4: 6, Phase 5: 4)
- Unmapped: 0

---
*Requirements defined: 2026-12-01*
*Last updated: 2026-12-01 after roadmap creation*

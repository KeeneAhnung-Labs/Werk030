# Werk030

## What This Is

Werk030 is a software factory where a team's people set goals and approve, and agents do the work, for every product the team runs. Business requests become specs, specs become tested pull requests, and merged PRs become launch content. People own the decisions; agents own the execution. Docs say Werk030; code says `factory`.

This is the factory's own repo, not a product repo. It builds and operates the infrastructure that runs agents in adopted product repos. It serves the owner, engineers, the approver, marketing and the sponsor, and it is an internal tool for one team, not a product with customer traffic.

## Core Value

A team's people set goals and approve, and agents do the work, within a budget and with every step on the record.

## Requirements

Source of truth is `docs/`: `docs/01-BRD.md` (`FBR-xx`, `FRN-xx`, goals G1 to G8, pending decisions D1 to D6), `docs/02-NFR.md` (`FNFR-xx`) and `docs/03-DELIVERY-PLAN.md` (`FADR-xx`, phases, progress). The full list with phase mapping is `.planning/REQUIREMENTS.md`.

### Validated

None yet. Nothing has been verified under this planning setup. Ticked boxes in `docs/03-DELIVERY-PLAN.md` §8 are not treated as validation, because the known gaps in `docs/RENAME-PLAN.md` §8 say the console run path, admission, cost accounting, crew dispatch and audit integrity do not work as ticked. What is measured: the guard-hook overhead passes FNFR-01 (8 ms p95, 4.2 to 4.3 MB), and at the 30 Nov 2026 baseline `cargo test` passed 67 of 67 and the safety suite 56 of 57 suites.

### Active

All 112 active requirement IDs are v1 scope (`FNFR-20` and `FNFR-73` are withdrawn):

- [ ] Organizations and products: `FBR-01` to `FBR-05` (many orgs per deployment, repo profiles, market settings, org templates, roles per org)
- [ ] Intake: `FBR-10` to `FBR-15` (business and marketing request forms, spec agent, approve or reject cards, duplicate detection, pending-decision routing)
- [ ] Engineering delivery: `FBR-20` to `FBR-26` (build, QA, review and merge with evidence, merge policy, business acceptance, adopter rules, card mirror, bounce cap, pause and stop)
- [ ] Launch and marketing: `FBR-30` to `FBR-33` (launch drafts on merge, no agent publishes, marketing routines, brand voice)
- [ ] Agents as members and routines: `FBR-40` to `FBR-49` (roster, routines, Friday summary, wake only for work, pause and stop, identity, shared work system, lifecycle, typed handoffs, performance review)
- [ ] Governance, cost and record: `FBR-50` to `FBR-54` (spend, budgets with hard stop, audit log, human approval for outward actions, least privilege)
- [ ] Visibility: `FBR-60` to `FBR-62` ("needs you" inbox, org dashboard, portfolio view)
- [ ] Business rules: `FRN-01` to `FRN-09`
- [ ] Non-functional targets: 63 active `FNFR` rows across resources, performance, reliability, security, privacy, cost, observability, maintainability, usability and agent quality

### Out of Scope

- CRM, billing, accounting, customer support: `docs/01-BRD.md` §6 and risk R8 (scope creep into a business suite)
- Agents publishing or sending anything outside the team: hard rule (FBR-31, FBR-53, FNFR-35)
- Inbound chat connectors (Slack, WhatsApp and similar): `docs/01-BRD.md` §6
- Running Werk030 as a hosted service for other teams: `docs/01-BRD.md` §6
- Agent runtimes other than Claude Code (code work) and crewAI (non-code work): `docs/01-BRD.md` §6 and FADR-05. The agent-adapter contract and agent-neutrality are discovery work, not v1
- Console UI locales: FNFR-80, the UI is English only
- Container and network isolation of agent runs: discovery work (`docs/RENAME-PLAN.md` §8.2.5) with no requirement ID yet

## Context

**Where it stands (2026-12-01).** The root lanes (`skills/`, `scripts/`, `hooks/`, `workflows/`, `tests/`, imported from an upstream MIT project, credited in `NOTICE`), the Rust `factory` binary (`factory-cli/`), the Nuxt 4 console with a workers process (`console/`), a crews service (`crews/`) and the compose files exist. `docs/03-DELIVERY-PLAN.md` §8 has boxes 0.x, 1.1, 1.2, 2.1 to 2.6, 3.1, 3.3, 3.4, 4.0 and 4.0b ticked, 3.2 partial, and 1.3, 1.4, 1.5, 4.1, 4.2 and 4.3 open. The repo was renamed to Werk030 on 30 Nov 2026 (steps 0 to 6 of `docs/RENAME-PLAN.md`).

**Phase 1 of the delivery plan is open.** The Paperclip pilot (D3), the adapter spike and Gate G1 have no results: `docs/phase1-results.md` is empty. The console was built before the pilot ran. FADR-01's flip condition has therefore never been evaluated. See `<decisions>` below.

**Known gaps (`docs/RENAME-PLAN.md` §8, read from the code and not confirmed by running it).** The console run path does not work end to end: `claimNextRun` reads the wrong row shape, admission counts the run itself and cancels refused runs, `agents` and `principals` are separate tables, runs start in an empty temp dir with cost 0, the HMAC canonical JSON differs between Python and TypeScript, and crew dispatch is a stub. The audit log is append-only by convention only, org middleware fails open, the merge gate accepts a `done` comment from any writer, guard hooks fail open, and there is no CI. The roadmap closes these in Phases 2 to 5 (`.planning/ROADMAP.md`, gap ledger).

**Processes.** Console server (Nuxt 4, Nitro BFF, `:3000`), console workers (Bun, queue, runs, routines, budgets, GitHub sync), crews (FastAPI and crewAI, `:8001`), and the `factory` binary (hooks and board scripts, not a process). One Postgres, one NATS with JetStream, ZITADEL at `:8080`. Agent code runs are planned through `@paperclipai/adapter-claude-local`; today the workers always fall back to `claude -p` because the package is not in `package.json`.

**Scale assumptions (`docs/01-BRD.md` §10).** At most 15 people, 8 orgs, 40 defined agents, 4 agent runs at once (2 on Opus) per instance. One owner operates it at first, and most of the factory is built by its own lanes. The console holds personal data (team members, run transcripts); the privacy targets use the GDPR as reference.

**Success measures.** Goals G1 to G8 in `docs/01-BRD.md` §5 (products served, business requests through the factory, nothing lands broken, lead time and human touches, cost attributed and within budget, lean footprint, launch content within 1 h, agents accountable), with targets still "(proposed)". Where each is made measurable is in `REQUIREMENTS.md`.

**Open doc fixes (listed, not done).** Revise FRN-03 in `docs/01-BRD.md`; clarify the technology register's "Pinned version" column; replace the stale session-cookie text in `docs/06-ARCHITECTURE.md` §3; correct the option labels in `docs/phase1-results.md`. Each has a closing phase in `ROADMAP.md`.

**Ingest.** Built from 10 docs by `/gsd-ingest-docs` (intel in `.planning/intel/`, conflicts in `.planning/INGEST-CONFLICTS.md`: 0 blockers, 3 warnings resolved by the owner on 2026-12-01). Not ingested: `docs/00-README.md`, `docs/05-BUILD-PROMPT.md`, `docs/runbook/`, `docs/templates/`, `AGENTS.md`, `CLAUDE.md`. `docs/research/` is raw and unverified and feeds no requirement or decision.

## Constraints

- **Tech stack (locked)**: modular monolith in one repo: Nuxt 4 on Bun with a Nitro BFF and a workers process, FastAPI with crewAI, a Rust `factory` binary, Postgres, NATS (JetStream), ZITADEL, Infisical. No Fastify. See `<decisions>`.
- **`factory` dependencies**: only clap, serde and serde_json, anyhow, regex, globset; shell out to `gh` and `git`; no tokio and no GitHub SDK. Ask the owner before adding any dependency to `Cargo.toml` (FADR-07, `AGENTS.md` rule 12).
- **Concurrency**: at most 4 runs at once and 2 on Opus; a run that would exceed the cap is re-queued, never started (FNFR-08).
- **Tenancy**: every table has `org_id` and every query filters by it; a route for org A never returns org B data (FNFR-31, FNFR-76). No market text in code, routes or prompts (FRN-04).
- **Security**: the user's JWT never leaves the BFF; service calls to crews are HMAC-SHA256-signed with a 300 s replay window (FNFR-34); secrets never in git, production secrets from Infisical (FNFR-32); the `activity` audit table is append-only (FNFR-38); API routes return `{ _degraded: true }` on unknown errors and re-throw 401, 403 and 404 (`AGENTS.md` rule 6).
- **Human approval**: agents are principals, never the accountable party; approvals reserved for a human check `kind = human` (FRN-08). Agents never publish.
- **Boundaries**: never commit to an adopted product repo from here; ask the owner before any GitHub write outside this repo, including creating repos or Projects; do not install or run Paperclip (the pilot runs outside this repo).
- **Language**: console UI, code, commits and engineering notes are English; specs, task titles and card bodies are English (owner resolution); launch drafts, marketing content, SEO findings and summaries follow the org's `locale`.
- **Platforms**: one build of each part on macOS arm64 (dev) and Linux arm64 (production) (FNFR-74).
- **Repo hygiene**: files under 500 lines; commits short with no `Co-Authored-By` and a `Factory-Run: <run_id>` trailer on lane commits; at most 1 to 2 Opus subagents at a time, each writer in its own worktree; roles named, never people; no company, product or market names.
- **Change lanes**: DB schema, access control, personal data, money, secrets and infra changes are red lane and need another person's review before production (`AGENTS.md`).
- **Verification before every push**: `bash tests/run-safety.sh`, `cd factory-cli && cargo test`, `cd console && bun test tests`, and `cd crews && uv run ruff check . && uv run pytest -m "not live"`.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| FADR-01 Hybrid import (option C) | Fit with the stack, small surface, keeps the strong merge gate | Locked; flip check unevaluated (Phase 1) |
| FADR-02 One Nuxt/Nitro app plus workers, no Fastify | Proven pattern, no HMAC hop inside, one process to secure | Locked; pending |
| FADR-03 Postgres is the queue, NATS only nudges | One durable system | Locked; pending (run path has gaps) |
| FADR-04 GitHub is source of truth for dev cards | No double entry, lanes depend on it | Locked; pending |
| FADR-05 Claude Code for code, crewAI for non-code | No coding harness for specs and posts | Locked; flip rule: crewAI evals under 90% (Phase 5) |
| FADR-06 ZITADEL OIDC for people, GitHub App tokens for agents | Self-hostable, short-lived repo-scoped tokens | Locked; pending |
| FADR-07 Rust only for `factory` | Per-call overhead is in the hooks | Locked; pending |
| FADR-08 Drizzle on postgres-js, drizzle-kit migrations | Type-safe SQL, generated migrations | Locked; pending (revised 30 Nov 2026) |
| Spec content is English; locale applies to launch drafts, marketing content, SEO findings and summaries | Matches `docs/06-ARCHITECTURE.md` §5 and `AGENTS.md`; FRN-03 text must follow | Owner resolution 2026-12-01; FRN-03 revision pending (Phase 5) |
| Register versions are floors; exact pins live in committed lockfiles | Satisfies FNFR-37 once `crews/uv.lock` exists | Owner resolution 2026-12-01; `crews/uv.lock` not committed (Phase 2) |
| Cross-reference cycle among BRD, NFR and plan downgraded to a warning | Mutual citations, not a loop; strict handling would block all extraction | Owner accepted 2026-12-01 |
| RENAME-PLAN §8 gaps are current-state facts; ticked boxes 2.3, 2.5, 3.1 are not proof | Owner directive at ingest | Roadmap Phases 2 to 5 close them |
| Roadmap is 7 phases; the CI part of box 4.3 is pulled forward to Phase 2 | Every NFR check needs CI, and none exists. A planning decision, not a docs decision | Pending the owner's review of the roadmap |

<decisions>
## Locked decisions (ADR-class)

Source: `docs/03-DELIVERY-PLAN.md` §3 and §4. Locked by the owner's manifest override at ingest (2026-12-01); the source's own status line reads "draft — pending the owner's review", and §4 says each decision "becomes an ADR file once accepted". Plan to these as in force.

**Caveat on FADR-01.** Its flip condition is "Pilot result in §2": a pilot that shows Paperclip covers at least 80% of the MVP FBRs, a UI acceptable to the approver, and an idle footprint that fits FNFR-03 and FNFR-04. That condition has not been evaluated. D3 is open, boxes 1.3 to 1.5 are unticked, `docs/phase1-results.md` is empty, and the console was built before any pilot. FADR-01 stays in force; Phase 1 (Gate G1) evaluates it. If the owner records option A, stop and re-plan Phases 3 to 7 before Phase 3 starts.

- **FADR-01** Hybrid import (option C). Keep the factory-board lanes plus the Rust `factory` binary, import Paperclip's adapter package, port Paperclip's core designs, own the Nuxt UI, use crewAI for non-code work. Option A (Paperclip as is) is the runner-up; option B (full rewrite) is rejected. Flip if the Phase 1 pilot shows the conditions above.
- **FADR-02** One Nuxt/Nitro app plus a `workers/` process; no Fastify. Flip if a module needs separate scaling or its own team.
- **FADR-03** Postgres is the queue; NATS only nudges (a 30 s poll covers a lost message). Flip if more than 50 runs per minute, or multi-region.
- **FADR-04** GitHub is the source of truth for dev cards; the console mirrors them through a GitHub App and changes card status only through the GitHub API. Flip if GitHub limits block a needed feature.
- **FADR-05** Claude Code for code work; crewAI for non-code crews; the same skill text is the instruction source for both. Flip if crewAI evals fall under 90% (FNFR-92) or show no RAM or cost gain; then run those as Claude Code lanes.
- **FADR-06** ZITADEL OIDC for people; GitHub App installation tokens for agents (FNFR-33). No flip condition stated.
- **FADR-07** Rust only for `factory` (hooks, scripts), with the locked dependency list in Constraints. No flip condition stated.
- **FADR-08** Drizzle ORM on the postgres-js driver, migrations with drizzle-kit (revised 30 Nov 2026). Flip if Drizzle blocks a needed query or migration pattern.

**Architecture sections of the same locked plan (no FADR ID).**
- **Modular monolith** (`docs/03-DELIVERY-PLAN.md` §3.1): three processes plus agent runs; the repo root keeps factory-board's layout; console modules (identity, orgs, work, approvals, agents, runs, routines, budgets, activity, github, notify) own their tables and other modules call the owner's service, never its tables (FNFR-71).
- **Agents are principals** (§3.1): one principal model with `kind = human | agent`; an approval reserved for a human checks `kind = human` (FRN-08); each agent row points to its accountable human role (FRN-07); an agent's permissions come from its agent role, and a run can drop permissions but never add them (FNFR-95); on GitHub agents act through the factory's GitHub App bot and the agent and run are named in each commit trailer and comment (FNFR-39).
- **Sources of truth** (§3.2, FRN-01): code, branches, PRs and dev cards live in GitHub and the console holds a read-only mirror; orgs, members, agents, approvals, budgets, routines, runs, Business and Marketing tasks and the audit log live in console Postgres; secrets in Infisical; identities in ZITADEL.
- **Runs, queue and checkout** (§3.5): `SELECT … FOR UPDATE SKIP LOCKED` claims, a per-agent advisory lock, merged repeat wakes, admission on caps (FNFR-08), budget (FNFR-51) and pause (FBR-44), code work through `@paperclipai/adapter-claude-local` `execute(ctx)` with the console supplying `ctx`, non-code work to crews over NATS and HMAC, every run writes tokens, cost, exit state and transcript link, and the agent process exits (FNFR-06). Fallback if the adapter spike fails: start `claude -p` directly from the workers, and rewrite stream parsing and cost accounting.

**Not decisions.** D1 to D6 in `docs/01-BRD.md` §9 are pending decisions (D6 resolved 27 Nov 2026; D1 to D5 open). R1 to R9 in `docs/RENAME-PLAN.md` are history. The `docs/phase1-results.md` checkboxes are placeholders.
</decisions>

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition:**
1. Requirements invalidated? Move to Out of Scope with reason
2. Requirements validated? Move to Validated with phase reference
3. New requirements emerged? Add the ID in `docs/` first, then to Active
4. Decisions to log? Add to Key Decisions; a new FADR or D-number is added in `docs/` first
5. "What This Is" still accurate? Update if drifted

**After each milestone:**
1. Full review of all sections
2. Core Value check: still the right priority?
3. Audit Out of Scope: reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-01 after roadmap creation from ingest*

# Werk030

## What This Is

Werk030 is an open-source software factory for a small team that runs several products. The team's
people set goals and approve, and agents do the work: business requests become specs, specs become
tested pull requests, and merged PRs become launch content, for every product, within a budget,
with every step on the record (`docs/01-BRD.md` §3). Docs say Werk030; code says `factory`.

## Core Value

Nothing merges without proof, nothing leaves the team without a human, and every agent action is
attributable and paid for (BRD §3, goals G3, G5, G8).

## Source of truth

`docs/` decides; `.planning/` plans. Requirements, quality targets, decisions and phase progress live
in `docs/01-BRD.md` (FBR, FRN, G1–G8, D1–D6), `docs/02-NFR.md` (FNFR) and
`docs/03-DELIVERY-PLAN.md` (FADR, phases, §8 progress). Every item in `.planning/` cites those IDs. A
new requirement or decision gets its ID in `docs/` first, then a reference here.

## Milestones

| # | Milestone | Proves |
|---|---|---|
| M1 | **Discovery** (current): the brief's discovery method (`.planning/BRIEF*.md` §23, phases A–E) applied to the BRD product and the existing code | `docs/` describe what the code actually is, and the M2 scope is decided and traceable |
| M2 | **Works end to end**: a business request filed in the console becomes approved cards, the lanes build, test and review them into a merged PR on a sandbox repo, and launch drafts appear, on a developer Mac via `claude -p`. Includes CI and four security fixes | The §3.4 flow of `docs/03-DELIVERY-PLAN.md` runs |
| M3 | **Production and second org**: plan Phase 4 (4.1 production host, 4.2 second org, 4.3 governance) | Two orgs run side by side on a production host |

## Requirements

### Validated

Existing capabilities, from `.planning/codebase/` and `README.md` → Status:

- ✓ Engineering lanes: Build → QA → Review → merge gate from a GitHub Project board, with evidence on the PR (FBR-20, FBR-21, FBR-25) — existing
- ✓ `factory` Rust CLI with guard hooks and semantic exit codes; old script paths are shims (FADR-07, plan §8 boxes 0.1–0.7) — existing
- ✓ Adoption: `factory factory-adopt` / `factory-update` install skills and hooks into a product repo (plan 4.0b) — existing
- ✓ Console: ZITADEL login, orgs, principals (people and agents), memberships, approvals, inbox, budgets, routines, run records (FBR-01, 05, 13, 45, 51, 60; plan boxes 2.1–2.6) — existing, run path broken
- ✓ Crews service: spec, launch, marketing and SEO crews behind HMAC-signed calls (FBR-12, 30, 32; plan box 3.1) — existing, not wired from the worker loop
- ✓ Skills: factory-board, -build, -qa, -review, -spec, -launch, -rules, -copy-review, -collect, -adopt, with trigger and behaviour evals (`skills/REVIEW.md`) — existing

### Active (Milestone 1: Discovery)

Discovery deliverables. Each one updates or adds a file in `docs/`; the detail is in
`.planning/REQUIREMENTS.md`.

- [ ] Product discovery checked against the BRD: problem, personas, jobs to be done, positioning and non-goals; gaps recorded as BRD revisions (brief §23 phase A)
- [ ] Technical research with primary sources: agent integration (`claude -p`, adapter, MCP), durable workflow vs the Postgres queue (FADR-03), sandbox and isolation options, policy engines (OPA), GitHub App integration, supply-chain security (brief §23 phase B)
- [ ] Architecture as built: system context and container views, bounded contexts against the modular monolith, workflow and run state model, event model (NATS subjects), data ownership (FRN-01), and ADRs for the undocumented decisions the codebase map found (brief §23 phase C)
- [ ] Security and governance: trust boundaries, threat model, agent permission model, execution isolation strategy (a worktree is not a boundary), credentials, approval model, policy enforcement, audit and evidence, emergency stop (brief §23 phase D, FRN-06, FBR-53, FBR-54)
- [ ] Implementation strategy for M2: gap analysis of code against `docs/` and `AGENTS.md`, testing and CI strategy, local dev environment, and the M2 scope with acceptance criteria (brief §23 phase E)

### Out of Scope

- The brief's product vision (agent-agnostic orchestration for Claude Code, OMP and OpenCode; GitHub as a replaceable provider) — the owner kept the BRD as the vision on 1 Dec 2026; BRD §6 limits runtimes to Claude Code and crewAI, and FRN-01 keeps GitHub as the source of truth for cards
- Code changes in M1 — discovery comes before implementation (brief §23); the run-path fixes, CI and security fixes are M2
- Everything in BRD §6 "Out of scope": CRM, billing, support; agents publishing externally; inbound chat connectors; hosting Werk030 for other teams
- Naming an organisation or its other projects — repo rule (CLAUDE.md); the owner had no preference on 1 Dec 2026, so the earlier "leave it out for now" stands
- Paperclip server and its source — repo rule 13; only the adapter package may be considered, after the spike (D3)

## Context

- **Brownfield.** Most of the plan's Phases 0–3 are built (`docs/03-DELIVERY-PLAN.md` §8). The rename to Werk030 is finished (`docs/RENAME-PLAN.md`).
- **Known gaps** (`docs/RENAME-PLAN.md` §8, `.planning/codebase/CONCERNS.md`): the console run path is not end to end; `dispatchToCrew()` and `syncOrg()` are never called from the worker loop; admission cancels refused runs instead of re-queuing; nothing publishes `factory.crew.marketing-seo`; the audit log is append-only by convention only; any non-viewer member can change an agent's budget and model; worker→crews signing drops nested keys (latent); no CI; no container or network isolation for runs; OPA is never evaluated; there is no git remote.
- **Docs that disagree with code** (`.planning/codebase/STACK.md`, `ARCHITECTURE.md`): `signedProxyHeaders` and `factory-cli/src/cmd/run.rs` are cited but don't exist; `@nuxt/ui` and crewAI versions differ from the technology register; crews has no `pyproject.toml` or tests; Dockerfiles copy `bun.lockb*` but the lockfile is `bun.lock`; the Paperclip adapter is imported but not a dependency.
- **Discovery input:** the owner's security-first brief, saved without organisation names as `.planning/BRIEF.md`, `BRIEF-2.md`, `BRIEF-3.md`. It supplies the method (§23) and principles (§3, §10–17); the BRD supplies the product.

## Constraints

- **Source of truth**: `docs/` holds requirements, decisions and progress; `.planning/` cites their IDs — one home per fact (FRN-01, AGENTS.md rule 4)
- **Stable IDs**: never renumber or delete FBR/FNFR/FRN/FADR IDs; new ones go at the end of their group; run the ID check in `CLAUDE.md` before committing doc changes
- **Agents**: at most 1–2 Opus subagents at a time; each writing agent gets its own worktree and files (CLAUDE.md, rule 14)
- **Files**: under 500 lines (AGENTS.md rule 16)
- **No company, product or market names** in docs, templates or skills; name roles, not people (CLAUDE.md)
- **GitHub writes outside this repo** (repos, Projects) need the owner's OK first; the owner creates the M2 sandbox repo and board (AGENTS.md rule 0)
- **Model access in M2**: local `claude -p` (D5 for production stays open until M3)
- **Timeline**: no fixed date; each milestone ends when its proof passes

## Key Decisions

| Decision | Rationale | Outcome |
|---|---|---|
| The BRD stays the product vision; the brief supplies discovery method and security principles | Owner's choice, 1 Dec 2026 | — Pending |
| Milestones: M1 discovery → M2 works end to end → M3 production and second org | Brief §23: discovery before implementation; owner's choice, 1 Dec 2026 | — Pending |
| `.planning/` derives from `docs/` and cites FBR/FNFR/FADR IDs | One home per fact (FRN-01); owner's choice, 30 Nov 2026 | — Pending |
| M2 runtime is local `claude -p`; drop the dead Paperclip adapter import | The adapter isn't a dependency; every run already falls back to `claude -p` | — Pending |
| M2 includes CI and four security fixes: owner check on agent edits, HMAC canonical signing, DB-enforced append-only audit log, tenant-scope audit of every route | Owner's choice, 1 Dec 2026 | — Pending |
| D2: approver and marketing work in the console only; GitHub accounts only for people who review code | BRD recommendation; owner's choice, 1 Dec 2026 (record in `docs/01-BRD.md` §9) | — Pending |
| The owner creates the M2 sandbox repo and Project; agents never create repos | AGENTS.md rule 0 | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active (with its ID added to `docs/` first)
4. Decisions to log? → Add to Key Decisions (and as an FADR in `docs/03-DELIVERY-PLAN.md` §4 when architectural)
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-01 after initialization*

# Werk030 — documentation index

**Last updated:** 18 December 2026 · **Status:** runs locally; not yet tried against real GitHub with a real model (`RENAME-PLAN.md` §8)

Werk030 is one system where a team's people set goals and approve, and agents do the work, for
every product: business requests → specs → tested PRs → launch content.

| # | Document | What it holds | Read when |
|---|---|---|---|
| 01 | [`01-BRD.md`](01-BRD.md) | Business requirements `FBR-xx`, rules `FRN-xx`, goals and metrics, pending decisions D1–D7 | Before deciding what the factory does |
| 02 | [`02-NFR.md`](02-NFR.md) | Quality targets `FNFR-xx` with how each is verified and the baselines | Before designing or accepting a phase |
| 03 | [`03-DELIVERY-PLAN.md`](03-DELIVERY-PLAN.md) | Options, architecture, decisions `FADR-xx`, phases, risks, progress (§8) | Before planning or building |
| — | [`adr/`](adr/) | One file per FADR once it needs more than its row in the plan's §4: context, options, consequences, flip rule | Before accepting or revisiting a decision |
| 05 | [`05-BUILD-PROMPT.md`](05-BUILD-PROMPT.md) | The prompt that continues the factory's own work in a new Claude Code session | To start a build session |
| 06 | [`06-ARCHITECTURE.md`](06-ARCHITECTURE.md) | Stack, conventions, DB patterns, auth, NATS subjects, testing: practical reference | Before adding code |
| 08 | [`08-TECHNOLOGY-REGISTER.md`](08-TECHNOLOGY-REGISTER.md) | Every tool: owner role, license, pinned version, ring (lab/staging/prod), exit tested | Before adding or upgrading a dependency |
| 09 | [`09-FACTORY-ADOPTION.md`](09-FACTORY-ADOPTION.md) | How to adopt Werk030 in a product repo | When adopting a repo (run `/factory-adopt`) |
| 10 | [`10-WORKFLOW.md`](10-WORKFLOW.md) | The full workflow: planning → factory lanes → GitHub; slash commands, headless pipeline, console pages | **Read this first** for the complete picture |
| 11 | [`11-HOW-IT-WORKS.md`](11-HOW-IT-WORKS.md) | What `main` does today, with diagrams: parts, runs, approvals, sync, merge gate, what protects what | **To understand the system** |
| — | [`runbook/using-werk030.md`](runbook/using-werk030.md) | Using the console: setup, request to draft PR, acceptance, launch drafts, stop and pause, troubleshooting | Before trying it |
| — | [`RENAME-PLAN.md`](RENAME-PLAN.md) | The rename to Werk030: decisions, rename map, scan, and known gaps (§8) | Before trusting any "works" claim |
| — | [`research/2026-11-30-external-research.md`](research/2026-11-30-external-research.md) | Raw external research notes for the architecture discovery (not decisions) | Before an architecture decision |
| — | [`templates/ADOPTER-CONTEXT.md`](templates/ADOPTER-CONTEXT.md) | The context file an adopter copies into its repo as `docs/ADOPTER-CONTEXT.md` | When adopting a repo |
| — | [`runbook/onboard-org.md`](runbook/onboard-org.md) | Step-by-step onboarding of a product repo as a new org | When adding an org |
| — | [`runbook/agent-messages.md`](runbook/agent-messages.md) | Agent-to-agent messages through the console: what works today, local setup, routes, troubleshooting (FBR-64, not finished) | Before trying or building on agent messages |
| — | [`runbook/slack-channel.md`](runbook/slack-channel.md) | Slack team channel `#software-factory`: setup, guideline for people and agents, troubleshooting (FBR-63) | When setting up or using the channel |

Numbers 04 and 07 were company-specific and are in `archive/docs/`.

## The decision in one paragraph

Keep the upstream engineering lanes (now `factory-*`) and port their glue to one Rust binary
(`factory`). Install Paperclip's Claude Code adapter from npm instead of copying it. Rewrite
Paperclip's core ideas (orgs, wake queue, budgets, routines, approvals) small, inside a Nuxt 4
console with its own English UI: a Nitro BFF plus a workers process, no Fastify. Run Business and
Marketing work on crewAI crews. Gate G1 confirmed this on 16 Dec 2026: the console is built directly,
without a Paperclip pilot.

## Phase status

| Phase | What | Status |
|---|---|---|
| 0 | `factory` Rust binary, script shims, guard hooks | Done |
| 1 | Skills (spec, launch, rules, copy-review), issue templates | Done (open: adapter spike 1.4; D2 and D5 from 1.5) |
| 2 W1–W4 | Console skeleton, auth, orgs, GitHub App, webhooks, queue, runs, approvals, inbox | Done; end to end in tests only (`RENAME-PLAN.md` §8.1) |
| 2 W5 | Budgets, routines, pause/stop controls | Done |
| 2 W6 | RBAC enforcement, injection fixture, a11y/mobile e2e, perf seed | Done |
| 3.1 | `crews/`: FastAPI + crewAI + NATS + HMAC, spec and launch crews, eval fixtures | Done |
| 3.2 | Production deploy files, runbook, backups | Partial: compose files only |
| 3.3 | Marketing routines: content-calendar crew, SEO crew | Done |
| 3.4 | Agent performance metrics: weekly computation, 12-week UI | Done |
| 4.0 | Lanes, templates, tech register, `factory.yaml`, repo profile skill | Done |
| 4.0b | Pipeline for product repos: `/factory-adopt`, org bootstrap, run trigger | Done |
| 4.1 | Production deploy: host, TLS, runbook, backups, observability | Not done |
| 4.2 | Second-org onboarding: `factory.yaml` live, trust ladder, first spec run | Not done |
| 4.3 | Governance: OPA at runtime, scoring, lessons register, CI | Partial: CI and the lessons register exist |

## Open decisions

- **D2** GitHub accounts for the approver and marketing roles (console only recommended)
- **D4** Where production runs
- **D5** Model access: subscription seats or API keys

See `01-BRD.md` §9 for the full decision log.

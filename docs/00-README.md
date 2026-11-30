# SoulTech Factory — documentation index

**Last updated:** 28 November 2026 · **Status:** Phase 4.0 + 4.0b on main; F2 features + GSD bridge in open PRs

The SoulTech Factory is one system where SoulTech's people set goals and approve, and agents do
the work, for every product: business requests → specs → tested PRs → launch content.

| # | Document | What it holds | Read when |
|---|---|---|---|
| 01 | [`01-BRD.md`](01-BRD.md) | Business requirements `FBR-xx`, rules `FRN-xx`, goals and metrics, pending decisions D1–D6 | Before deciding what the factory does |
| 02 | [`02-NFR.md`](02-NFR.md) | Quality targets `FNFR-xx` with how each is verified and today's baselines | Before designing or accepting a phase |
| 03 | [`03-DELIVERY-PLAN.md`](03-DELIVERY-PLAN.md) | Options, architecture, decisions `FADR-xx`, phases 0–4 with dates, risks, progress | Before planning or building |
| 04 | [`04-SOULTECH-CONTEXT.md`](04-SOULTECH-CONTEXT.md) | People, products, verify commands, non-negotiable rules | Always, for any agent working here |
| 05 | [`05-BUILD-PROMPT.md`](05-BUILD-PROMPT.md) | The prompt that starts or continues the build in a new Claude Code session | To start building |
| 06 | [`06-ARCHITECTURE.md`](06-ARCHITECTURE.md) | Stack, conventions, DB patterns, auth, NATS subjects, testing — practical reference | Before adding code |
| 07 | [`07-STACK-BLUEPRINT.md`](07-STACK-BLUEPRINT.md) | Canonical technology choices across all SoulTech products — full layer diagram, deviations, open decisions | Before starting a new service or proposing a new dependency |
| 08 | [`08-TECHNOLOGY-REGISTER.md`](08-TECHNOLOGY-REGISTER.md) | Every tool: owner, license, pinned version, ring (lab/staging/prod), exit tested, approved by | Before adding or upgrading a dependency |
| 09 | [`09-FACTORY-ADOPTION.md`](09-FACTORY-ADOPTION.md) | Step-by-step guide for onboarding a product repo into the factory pipeline (Layer 1 + Layer 2) | When adopting a new repo (run `/factory-adopt`) |
| 10 | [`10-WORKFLOW.md`](10-WORKFLOW.md) | Full workflow guide: GSD planning → factory execution → GitHub; slash commands, headless pipeline, console pages | **Read this first** for the complete picture |

## The decision in one paragraph

Keep super-board's engineering lanes and port their glue to one Rust binary (`stf`). Install
Paperclip's Claude Code adapter from npm instead of copying it. Rewrite Paperclip's core ideas
(orgs, wake queue, budgets, routines, approvals) small, inside a Nuxt 4 console with SoulTech's own
UI in es-419: a Nitro BFF plus a workers process, no Fastify. Run Business and Marketing work on
crewAI crews. A one-week Paperclip pilot (Gate G1, 16 Dec) can flip this to adopting Paperclip as it is.

## Phase status

| Phase | What | Status |
|---|---|---|
| 0 | stf Rust binary, super-board shims, guard hooks | ✅ Done |
| 1 | Skills (spec, launch, rules, copy-review), adapter spike, issue templates | ✅ Done (1.3–1.5 pending CTO) |
| 2 W1–W4 | Console skeleton, auth, orgs, GitHub App, webhooks, queue, runs, approvals, inbox | ✅ Done |
| 2 W5 | Budgets, routines, pause/stop controls | ✅ Done |
| 2 W6 | RBAC enforcement, injection fixture, a11y/mobile e2e, perf seed | ✅ Done |
| 3.1 | crews/ scaffold — FastAPI + crewAI + NATS + HMAC, spec + launch crews, eval fixtures | ✅ Done |
| 3.2 | VPS deploy — Hetzner CAX21, Minga, backup scripts, runbook | ⏳ Blocked — CTO confirms Minga |
| 3.3 | Marketing routines — content-calendar crew, SEO crew, marketing-agent role | ✅ Done |
| 3.4 | Agent performance metrics — weekly computation, 12-week UI | ✅ Done |
| 4.0 | Wave 1: lanes, templates, tech register, factory.yaml, Tatú skill, D6 confirmed | ✅ Done (27 Nov) |
| 4.0b | Factory pipeline for product repos: `/factory-adopt` wizard, org bootstrap, run trigger | ✅ Done (28 Nov) |
| 4.1 | Phase 3.2 completion: VPS, observability, Bedrock, Resend | ⏳ Blocked — Minga + AWS Bedrock |
| 4.2 | Tatú onboarding: factory.yaml live, org in console, trust ladder, first spec run | ⬜ After Gate G1 (22 Mar) |
| 4.3 | Full governance: OPA, scoring, lessons register, BuyBolivia as Org 3 | ⬜ Planned |

## Planned orgs

| Org | Repos | Phase |
|---|---|---|
| SoulTech Marketplace | `soultech-marketplace-web`, `soultech-marketplace-agents` | Active from Phase 2 |
| Tatú | `tatu` (React + Vite, Fastify → Nitro pending) | Phase 4 — decision D6 |

See `04-SOULTECH-CONTEXT.md` for the full org onboarding checklist and VPS infrastructure plan.

## Open decisions

- **D2** GitHub accounts for the commercial team (CTO) — console-only recommended
- **D3** Paperclip pilot result — CTO runs 30 Nov → 4 Dec
- **D5** Model access: subscription seats or API keys?
- **D6** Which product goes second (Tatú confirmed verbally, pending formal decision)
- **Gate G1** 16 Dec — confirms Option A (Paperclip) or stays on Option C (hybrid)

See `01-BRD.md` §9 for full decision log.

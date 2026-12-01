# Decisions (locked ADR-class intel)

Origin: `docs/03-DELIVERY-PLAN.md` only. The classifier tagged it `type: plan`; the owner set it to ADR, locked, precedence 0 through the manifest. The source's own status line says "draft — pending the owner's review" and §4 says "Each becomes an ADR file once accepted". Locked status below comes from the owner override, not from the source's status field.

No other ingested document yields a decision. `docs/RENAME-PLAN.md` R1–R9 are context only (see `context.md`). `docs/01-BRD.md` D1–D6 are pending decisions, not decisions (see `requirements.md`, Pending decisions). `docs/phase1-results.md` placeholders are not decisions.

## FADR-01: Hybrid import (option C)
- source: docs/03-DELIVERY-PLAN.md §4 (options in §2)
- status: locked (owner manifest override)
- decision: Keep the factory-board lanes (plus the Rust `factory` binary), import Paperclip's adapter package, port Paperclip's core designs, own the Nuxt UI, and use crewAI for non-code work. Option A (Paperclip as is) is the runner-up. Option B (full rewrite) is rejected. Why: fit with the stack and rules, small surface to maintain, keeps the strong merge gate. Flip if: the Phase 1 pilot result in §2 (pilot shows Paperclip covers >= 80% of MVP FBRs, UI acceptable to the approver, idle footprint fits FNFR-03/04).
- scope: overall approach; Paperclip adoption; Phase 2 build

## FADR-02: One Nuxt/Nitro app plus a workers process; no Fastify
- source: docs/03-DELIVERY-PLAN.md §4
- status: locked (owner manifest override)
- decision: One Nuxt/Nitro app plus a `workers/` process. No Fastify. Why: a proven Nuxt + workers pattern; no HMAC hop inside; one process to secure. Flip if: a module needs separate scaling or its own team.
- scope: console web and workers process structure

## FADR-03: Postgres is the queue; NATS only nudges
- source: docs/03-DELIVERY-PLAN.md §4
- status: locked (owner manifest override)
- decision: Postgres is the queue; NATS only nudges. Why: state already lives in Postgres; one durable system, not two. Flip if: more than 50 runs/min, or multi-region.
- scope: wake queue, run dispatch, messaging

## FADR-04: GitHub is the source of truth for dev cards; the console mirrors them through a GitHub App
- source: docs/03-DELIVERY-PLAN.md §4
- status: locked (owner manifest override)
- decision: GitHub is the source of truth for dev cards; the console mirrors them through a GitHub App. Why: factory-board, lanes and merge gate depend on it; no double entry. Flip if: GitHub limits block a needed feature.
- scope: dev cards, PRs, card mirror, GitHub sync

## FADR-05: Claude Code for code work; crewAI for non-code crews
- source: docs/03-DELIVERY-PLAN.md §4
- status: locked (owner manifest override)
- decision: Claude Code for code work; crewAI for non-code crews; the same skill text is the instruction source for both. Why: no coding harness (300–800 MB) for writing specs and posts. Flip if: crewAI evals < 90% (FNFR-92) or no RAM/cost gain; then run those as Claude Code lanes, whose skills already work.
- scope: agent runtimes, spec and launch crews

## FADR-06: ZITADEL OIDC for people; GitHub App installation tokens for agents
- source: docs/03-DELIVERY-PLAN.md §4
- status: locked (owner manifest override)
- decision: ZITADEL OIDC for people; GitHub App installation tokens for agents. Why: self-hostable, standard OIDC; short-lived, repo-scoped tokens (FNFR-33). Flip if: none stated.
- scope: authentication of people, GitHub credentials of agents

## FADR-07: Rust only for `factory` (hooks, scripts)
- source: docs/03-DELIVERY-PLAN.md §4 (dependency list in §5 Phase 0 step 3)
- status: locked (owner manifest override)
- decision: Rust only for `factory` (hooks, scripts). Dependencies: clap, serde/serde_json, anyhow, regex, globset; shell out to `gh` and `git`; no tokio, no GitHub SDK. Why: that is where the per-call overhead is (FNFR-01); the console stays in the team's TS stack. Flip if: none stated.
- scope: `factory-cli/`

## FADR-08: DB access layer is Drizzle ORM on the postgres-js driver, migrations with drizzle-kit
- source: docs/03-DELIVERY-PLAN.md §4 (revised 30 Nov 2026: was "the same as one product repo")
- status: locked (owner manifest override)
- decision: DB access layer: Drizzle ORM on the postgres-js driver, migrations with drizzle-kit. Why: type-safe SQL and generated migrations, without a heavy client. Flip if: Drizzle blocks a needed query or migration pattern.
- scope: console database access and migrations

## Architecture style: modular monolith in one repo
- source: docs/03-DELIVERY-PLAN.md §3.1
- status: locked (owner manifest override; section is architecture, not an FADR row)
- decision: A modular monolith in one repo, deployed as three processes plus agent runs: a Nuxt app plus a `workers/` process talking over NATS, `crews/` (Python, FastAPI, crewAI), and `factory-cli/` (Rust). The repo root keeps factory-board's layout (`skills/`, `scripts/`, `hooks/`, `workflows/`, `tests/`). Console modules own their tables; other modules call the owner module's service, never its tables (FNFR-71). Modules: identity, orgs, work, approvals, agents, runs, routines, budgets, activity (append-only audit log), github, notify.
- scope: repo and process layout, console module boundaries

## Agents are principals
- source: docs/03-DELIVERY-PLAN.md §3.1
- status: locked (owner manifest override; section is architecture, not an FADR row)
- decision: People and agents share one principal model (`kind = human | agent`). An approval that policy reserves for a human checks `kind = human` (FRN-08). Each agent row points to its accountable human role (FRN-07). An agent's permissions come from its agent role; a run can drop permissions but never add them (FNFR-95). On GitHub, agents act through the factory's GitHub App bot identity, and the agent and run are named in each commit trailer and comment (FNFR-39).
- scope: identity, approvals, agent permissions, GitHub attribution

## Sources of truth (FRN-01)
- source: docs/03-DELIVERY-PLAN.md §3.2
- status: locked (owner manifest override; section is architecture, not an FADR row)
- decision: Code, branches, PRs, dev cards and their status live in GitHub (Issues + Project); the console holds a read-only mirror. Orgs, members, agents, approvals, budgets, routines, runs, Business/Marketing tasks and the audit log live in console Postgres. Secrets live in Infisical (nothing at rest elsewhere). Identities live in ZITADEL (console keeps member id + role).
- scope: data ownership across GitHub, Postgres, Infisical, ZITADEL

## Runs, queue and checkout (ported design)
- source: docs/03-DELIVERY-PLAN.md §3.5
- status: locked (owner manifest override; section is architecture, not an FADR row)
- decision: Wake rows are claimed with `SELECT … FOR UPDATE SKIP LOCKED`; a per-agent Postgres advisory lock gives one run per agent at a time; repeated wake requests for the same agent and task merge into one; NATS only nudges and a 30 s poll covers a lost message (FNFR-11, FNFR-21). Admission: a run starts only if caps allow (FNFR-08), the budget has room (FNFR-51) and the agent isn't paused (FBR-44). Code work runs through `@paperclipai/adapter-claude-local` `execute(ctx)` with the console supplying `ctx`; Paperclip's callback API (`PAPERCLIP_API_URL`/`KEY`) is not used; non-code work goes to crews over NATS + HMAC. Every run writes tokens, cost, exit state and transcript link, and the agent process exits (FNFR-06). Fallback if the adapter spike fails: start `claude -p` directly from the workers (loses the adapter's stream parsing and cost accounting, which must be rewritten).
- scope: workers queue, admission, execution, run ending

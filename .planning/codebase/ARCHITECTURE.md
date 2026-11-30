<!-- refreshed: 2026-11-30 -->
# Architecture

**Analysis Date:** 2026-11-30

Sources of truth: `docs/03-DELIVERY-PLAN.md` §3 (options, FADR decisions) and `docs/06-ARCHITECTURE.md` (conventions). Rules: `AGENTS.md`. Known gaps: `docs/RENAME-PLAN.md` §8. Docs say Werk030; code says `factory`.

## System Overview

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Humans (browser, English UI)            GitHub (code, cards, PRs)     │
└──────────┬───────────────────────────────────────┬───────────────────┘
           │ HTTPS (ZITADEL OIDC session)           │ webhook / gh CLI
           ▼                                        ▼
┌──────────────────────────────┐   ┌───────────────────────────────────┐
│ console server (Nitro BFF)   │   │ Root lanes (Claude Code skills)   │
│ `console/server/`  :3000     │   │ `skills/` `hooks/` `workflows/`   │
│ UI `console/app/`            │   │ `scripts/` shims → `factory` CLI  │
└──────┬───────────────┬───────┘   │ `factory-cli/` (Rust)             │
       │ Drizzle       │ NATS      └───────────────────────────────────┘
       ▼               ▼
┌──────────────┐  ┌──────────────────────────────┐   ┌─────────────────┐
│ Postgres     │◄─│ console workers (Bun)         │──►│ crews (FastAPI)│
│ schema in    │  │ `console/workers/`            │NATS│ `crews/` :8001 │
│ `console/    │  │ queue, routines, budgets,     │HMAC│ spec/launch/   │
│ server/db/`  │  │ metrics, adapter → `claude -p`│   │ marketing/seo   │
└──────────────┘  └──────────────────────────────┘   └─────────────────┘
```

Infra (compose project `factory`, `docker-compose.yml`): Postgres, NATS (JetStream), ZITADEL :8080, Mailpit, optional Infisical.

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| BFF API | Org-scoped REST routes, auth, webhook | `console/server/api/` |
| Auth guard | Reads sealed session cookie, sets `event.context.session`; public-path allowlist | `console/server/middleware/auth.ts` |
| Org guard | Membership/role check for `/api/orgs/:slug/**`; non-members get 404 | `console/server/middleware/org.ts`, `console/server/utils/rbac.ts` |
| Schema | All Drizzle tables (orgs, principals, memberships, activity, cards, agents, tasks, runs, budgets, routines, approval_requests, ...) | `console/server/db/schema.ts` |
| Run-status WS | Relays `factory.run.status.*` to browser | `console/server/routes/_ws/runs.ts` |
| Workers entry | NATS `factory.wake` nudge + 30 s poll, routines 60 s, weekly metrics, graceful shutdown | `console/workers/index.ts` |
| Queue | claim (`FOR UPDATE SKIP LOCKED`) → admission → execute → finish | `console/workers/queue.ts` |
| Adapter | Runs agent (`claude -p` fallback); `dispatchToCrew` maps agent role → crew subject | `console/workers/adapter.ts` |
| Budget | `checkBudget()` / `recordBudgetSpend()` | `console/workers/budget.ts` |
| Crews | FastAPI `/health`, `/run`, NATS subscriber, HMAC verify | `crews/main.py`, `crews/auth.py`, `crews/crews/*.py` |
| factory CLI | Guard hooks + board/GitHub commands, semantic exit codes | `factory-cli/src/main.rs`, `factory-cli/src/cmd/`, `factory-cli/src/hook/` |
| Lane skills | build → QA → review → merge-gate prompts | `skills/factory-*/` |

## Pattern Overview

**Overall:** Modular monolith in one repo, three long-running processes (console server, workers, crews) sharing one Postgres and one NATS, plus an offline CLI.

**Key Characteristics:**
- Principals model: `principals.kind = human | agent`; human-reserved approvals check kind.
- One home per fact (FRN-01): GitHub owns code/cards/PRs; Postgres owns orgs, agents, approvals, budgets, runs, audit.
- Multi-tenant: every table has `org_id`; market text only in `orgs.settings`.
- Degraded-read API (FNFR-04): handlers return `{ _degraded: true }` instead of 5xx.

## Layers

**UI:**
- Purpose: English console pages
- Location: `console/app/` (`pages/`, `components/Factory*.vue`, `composables/`)
- Depends on: BFF API via `$fetch`
- Used by: humans

**BFF / API:**
- Purpose: auth, validation, tenancy, persistence
- Location: `console/server/api/`, `console/server/utils/`, `console/server/middleware/`
- Depends on: `console/server/db/`, ZITADEL, GitHub App token (`console/server/utils/github-token.ts`)
- Used by: UI, GitHub webhook

**Data:**
- Location: `console/server/db/index.ts` (`useDb()`), `console/server/db/schema.ts`, `console/server/db/migrations/` (generated)
- Used by: server and workers (workers import `../server/db`)

**Workers:**
- Location: `console/workers/`
- Depends on: data layer, NATS, adapter, crews

**Crews:**
- Location: `crews/`; never writes Postgres, returns result dict

**Lanes / CLI:**
- Location: `skills/`, `hooks/`, `scripts/`, `workflows/`, `factory-cli/`
- Depends on: `gh`, `git`; independent of console

## Data Flow

### Primary Request Path (console API)

1. `console/server/middleware/auth.ts` sets session (dev mock in `import.meta.dev` only)
2. `console/server/middleware/org.ts` resolves org by slug, checks membership
3. Handler in `console/server/api/orgs/[slug]/...` queries via `useDb()`, filters by `org_id`, wraps in try/catch → `{ _degraded: true }`

### Agent Run

1. Route inserts `runs` row `queued` (e.g. `console/server/api/orgs/[slug]/tasks/[id]/assign.post.ts`)
2. `claimNextRun()` atomically sets `running` (`console/workers/queue.ts:13`)
3. `admissionCheck()` — cap 4 / opus 2, paused agent, budget hard-stop (`console/workers/queue.ts:29`)
4. `issueRunToken()` → `runWithAdapter()` (`console/workers/adapter.ts`)
5. `finishRun()` writes tokens/cost, `daily_spend`, `recordBudgetSpend`, task status, publishes `factory.run.status.{orgId}.{runId}` (`console/workers/queue.ts:87`)
6. `_ws/runs.ts` forwards status to browser

### Board Lane (root)

1. Skill (`skills/factory-build/`) picks a Ready card from the GitHub Project
2. Hooks call `factory hook <name>` guards; scripts shim to `factory <subcommand>`
3. `factory merge-gate` decides; exit 7 = human merge, 8 = needs-you

**State Management:**
- Server: stateless per request; all state in Postgres. Workers: module-level NATS connection in `console/workers/nats-pub.ts`.

## Key Abstractions

**Run / Task / Agent:** rows in `console/server/db/schema.ts`; runs move `queued → running → done|failed|cancelled`.
**Approval request:** `approval_requests` table; decided via `console/server/api/me/approvals/[id]/decide.post.ts` and the org variant.
**Shim:** `scripts/factory-*.sh` — resolve `$FACTORY_CLI`, sibling `factory`, or `factory-cli/target/release/factory`, then `exec factory <sub> "$@"` (see `scripts/factory-card.sh`).
**Delegated commands:** `factory-cli/src/cmd/delegate.rs` runs embedded Python/bash/jq from `factory-cli/src/cmd/impl/` (status, lane, approval, ...).

## Entry Points

- **Console server:** `console/nuxt.config.ts` → `bun run dev` (:3000)
- **Workers:** `console/workers/index.ts` → `bun run workers:dev`
- **Crews:** `crews/main.py` (uvicorn, :8001)
- **CLI:** `factory-cli/src/main.rs` (clap `Cmd` enum dispatch, lines ~137-182)
- **Installer:** `install.sh`; **Wave workflow:** `workflows/factory-wave.js`
- **Offline tests:** `tests/run-safety.sh`

## Architectural Constraints

- **Threading:** single event loop per process; workers fire `executeRun` without await to run concurrently up to cap.
- **Global state:** NATS client singleton `console/workers/nats-pub.ts`; `useDb()` pool `console/server/db/index.ts`.
- **CLI deps locked (FADR-07):** clap, serde/serde_json, anyhow, regex, globset only.
- **Files under 500 lines; functions under 50.**
- **Concurrency caps (FNFR-08), budget hard stop (FNFR-51), append-only `activity` (FNFR-38).**

## Where code differs from the docs

- `docs/06-ARCHITECTURE.md` lists `factory.crew.marketing-seo` as published from `console/workers/routines.ts`; no worker publishes it (only `crews/main.py` subscribes).
- `dispatchToCrew()` (`console/workers/adapter.ts`) and `syncOrg()` (`console/workers/github-sync.ts`) are defined but not called from `console/workers/index.ts`: crews and GitHub sync are not wired into the worker loop.
- `AGENTS.md` rule 2 cites `signedProxyHeaders` in `console/server/utils/`; it does not exist.
- Admission cancels refused runs instead of re-queuing, and the running count includes the run itself (`console/workers/queue.ts:61`; `docs/RENAME-PLAN.md` §8.1).
- `docs/06-ARCHITECTURE.md` §8 cites `crews/tests/`; it does not exist (only `crews/evals/`). Rust tests live in `factory-cli/src/` plus shell tests in `tests/`.
- `docs/06-ARCHITECTURE.md` §6 says register commands in `main.rs` + `cmd/mod.rs`; `AGENTS.md` says `cmd/run.rs`, which does not exist. Follow `main.rs` + `cmd/mod.rs`.
- `console/server/plugins/` is empty.

## Anti-Patterns

### Returning null/500 from a route
**What happens:** unhandled throw → 5xx.
**Why it's wrong:** breaks FNFR-04 read mode.
**Do this instead:** pattern in `AGENTS.md` "Route handler pattern"; re-throw errors with `status`.

### Trusting body IDs
**What happens:** agent/task IDs from the body used directly.
**Why it's wrong:** cross-tenant access (rule 5).
**Do this instead:** re-select with `org_id` filter, as in `console/server/api/orgs/[slug]/agents/[id].patch.ts`.

### Adding a script with logic
**What happens:** new bash/Python in `scripts/`.
**Do this instead:** implement in `factory-cli/src/cmd/`, leave a one-line shim, add `tests/test-*.sh`.

## Error Handling

**Strategy:** layer-specific (`docs/06-ARCHITECTURE.md` §7).
- API: `{ _degraded: true }`; HTTP errors re-thrown.
- Workers: log, mark run `failed`, never crash (`console/workers/queue.ts` catch).
- Crews: `{"error": ..., "run_id": ...}`, never 500.
- CLI: `anyhow::Result`, semantic exit codes.

## Cross-Cutting Concerns

**Logging:** `console.log/warn/error` with `[workers]`/`[queue]` prefixes; Python `logging` in crews.
**Validation:** `zod` in routes; HMAC (`crews/auth.py`, `console/workers/run-token.ts`).
**Authentication:** ZITADEL OIDC PKCE (`console/server/api/auth/`), sealed cookie (`console/server/utils/session.ts`), RBAC (`console/server/utils/rbac.ts`), GitHub webhook HMAC (`console/server/api/github/webhook.post.ts`).

---

*Architecture analysis: 2026-11-30*

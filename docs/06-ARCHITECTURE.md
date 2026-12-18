---
id: 2026-11-27-architecture-reference
type: reference
title: "Werk030 — Architecture reference"
created: 2026-11-27
status: current
---

# Werk030 — Architecture reference

Practical guide to the stack, conventions, and patterns used in this repo.
For the rationale and ADRs see `03-DELIVERY-PLAN.md §4`. For repo rules see `AGENTS.md`; each adopter's own rules live in its `docs/ADOPTER-CONTEXT.md` (template: `templates/ADOPTER-CONTEXT.md`).

## 1 · System map

```
Browser (English UI)
  ↕ HTTPS
console/ server  Nuxt 4 / Nitro BFF — API routes, auth, webhooks          :3000
  ↕ Drizzle / Postgres                 ↕ NATS subjects
console/ workers  Bun process — queue, runs, routines, budgets, metrics
crews/            FastAPI + crewAI — spec, launch, marketing, SEO crews    :8001
  ↕ Anthropic API
Agent runs        claude -p in one Docker container per run — code work, a clone per run
factory               Rust binary — merge-gate guard hooks, board scripts
```

Three long-running processes (console server, workers, crews) plus on-demand agent runs.
They share one Postgres database and one NATS server. ZITADEL handles human auth at :8080.

---

## 2 · Stack

### console/ — Nuxt 4 + Bun

| Concern | Library / tool |
|---|---|
| Framework | Nuxt 4 (`future.compatibilityVersion: 4`) |
| Runtime | Bun 1.2+ (Nuxt 4 requires `util.parseEnv` from Node 22 / Bun 1.2) |
| BFF / API | Nitro (built into Nuxt) |
| ORM | Drizzle ORM (`drizzle-orm` + `drizzle-kit`) |
| DB driver | `postgres` (pure-JS, no libpq) |
| Auth | `openid-client` v5 — PKCE flow with ZITADEL |
| UI components | `@nuxt/ui` v3 (Reka UI / Radix Vue) |
| Icons | `lucide-vue-next` |
| Class utilities | `clsx` + `tailwind-merge` |
| NATS | `nuxt-nats` module + `@nats-io/transport-node` |
| Validation | `zod` |
| Email | `nodemailer` |
| Tests | `bun test` (unit) + `testcontainers` (integration) + `@playwright/test` (e2e) |

### crews/ — FastAPI + Python

| Concern | Library / tool |
|---|---|
| Framework | FastAPI + uvicorn |
| Agent framework | crewAI |
| Package manager | `uv` |
| NATS | `nats-py` |
| Env | `python-dotenv` |

### factory-cli/ — Rust

| Concern | Detail |
|---|---|
| CLI | `clap` |
| Serialisation | `serde` / `serde_json` |
| Error handling | `anyhow` |
| Text matching | `regex`, `globset` |
| External calls | shells out to `gh` and `git` — no GitHub SDK, no tokio |

---

## 3 · Console conventions

### Directory layout

```
console/
  server/
    api/            Nitro route handlers (file-based routing)
    db/
      index.ts      exports useDb()
      schema.ts     all Drizzle tables + inferred types
    middleware/
      auth.ts       session guard — sets event.context.session
    utils/
      rbac.ts       requireOrgMember(event, orgId, role?)
      email.ts      sendEmail(to, subject, html)
      github-token.ts  getInstallationToken(installationId)
      github-issues.ts  issueWriter(link): issue writes with a token for that one repository
      requests.ts   fileRequest(): a request becomes an issue and starts the spec agent (FBR-10 to FBR-12)
      propose-cards.ts  the spec agent's answer becomes issues under the request, each waiting for an approval
      decide-approval.ts  decideApproval(): the decision and its GitHub change, together or not at all
      answer-ask.ts  answerAsk(): a person's answer goes to the agent, and a hired agent gets a new run
    routes/
      _ws/runs.ts   WebSocket handler (nuxt-nats, Bun native WS)
  workers/          Bun process — imported by workers/index.ts
  app/
    pages/          Vue pages (file-based routing)
    components/     Vue components
```

### API route pattern

Every route handler follows this shape:

```ts
export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    // ... logic ...
    return result
  } catch (err: unknown) {
    if ((err as { status?: number }).status) throw err  // re-throw HTTP errors
    return { _degraded: true }                          // FNFR-04: never return null on 5xx
  }
})
```

Rules:
- File name encodes method: `index.get.ts`, `index.post.ts`, `[id].patch.ts`, `[id].delete.ts`
- Org-scoped routes live under `api/orgs/[slug]/…`
- Resolve the org by slug first; return 404 if not found
- Call `requireOrgMember(event, org.id)` before writing any org-scoped resource
- Never pass the user JWT downstream — use HMAC-signed service calls (see §6)

### Database conventions

All tables are defined in `server/db/schema.ts` — one file, no splitting.

```ts
// All tables use uuid primary keys with defaultRandom()
export const things = pgTable('things', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  // ...
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Always export inferred types
export type Thing = typeof things.$inferSelect
```

Rules:
- Column names: `snake_case` in Postgres, `camelCase` in TS (Drizzle maps automatically)
- Every table has `orgId` (tenant isolation) and `createdAt`
- Mutable tables add `updatedAt`; the `activity` table is append-only (FNFR-38)
- Unique constraints declared in the table's second argument (`(t) => [unique().on(...)]`)
- Enums as `text(..., { enum: [...] })` — no Postgres enum type (easier migrations)
- `numeric` for money (`{ precision: 10, scale: 6 }` for cost, `scale: 4` for limits)
- Migrations: `bun run db:generate` → `bun run db:migrate`

### Auth — session cookie

`middleware/auth.ts` reads `session` cookie (base64 JSON), populates `event.context.session`.

```ts
export interface Session {
  principalId: string   // empty until first org request resolves it from zitadelId
  zitadelId: string
  email: string
  name: string
  orgs: string[]
  idToken: string
  accessToken: string
  expiresAt: number     // Unix timestamp (seconds)
}
```

Public paths bypassed: `/api/auth/callback`, `/api/auth/login`, `/api/health`, `/api/github/webhook`.

Cookie flags: `httpOnly: true`, `sameSite: 'lax'`, `secure: true` in prod only (dev runs HTTP).

### RBAC utility

```ts
await requireOrgMember(event, org.id)           // any member
await requireOrgMember(event, org.id, 'owner')  // specific role
```

The org guard (`server/middleware/org.ts`) runs first and reads the role table in `server/utils/access.ts`: which role may
write on which route, and who decides each kind of approval. A writing route that is not in the table refuses everyone.

Roles: `owner`, `engineer`, `approver`, `marketing`, `viewer`, agent roles.

---

## 4 · Workers conventions

Workers run as a separate `bun workers/index.ts` process (same codebase, different entry).

| File | Responsibility |
|---|---|
| `queue.ts` | recover runs of dead workers → claim (admission included) → execute → finish; heartbeat and stop watch. `runs.attempt` fences off a worker that lost its run; a run whose task is not assigned to its agent is cancelled |
| `adapter.ts` | `runWithAdapter()` — `claude -p` over a clone, then publish |
| `fence.ts` | the only way text from a card or handoff gets into a prompt: marked as data, with a code the text cannot know (FNFR-101). `crews/fence.py` does the same for crews |
| `workspace.ts` | reads the issue's text from GitHub and makes the run's clone; the git dir sits outside what the agent can write |
| `sandbox.ts` | one Docker container per run |
| `egress.ts`, `egress-proxy.mjs` | the run's own network with no way out, and the proxy that passes HTTPS to named hosts (FNFR-105) |
| `publish.ts` | commit, push `factory/run-<id>`, open a draft PR as the GitHub App |
| `crew.ts` | signed call to the crews service for spec, launch and marketing agents |
| `budget.ts` | `checkBudget()`, `recordBudgetSpend()` |
| `run-token.ts` | short-lived HMAC tokens agents present for mid-run callbacks |
| `nats-pub.ts` | `publishRunStatus(orgId, runId, status, costUsd)` → `factory.run.status.{orgId}.{runId}` |
| `routines.ts` | `fireRoutines()` — cron check, idempotency guard |
| `github-sync.ts` | `pollGitHub()`: once a minute, reads each repository not read for 9 min; same path as the webhook (`server/utils/github-ingest.ts`) |
| `metrics.ts` | `computeWeeklyMetrics()` — Sundays, writes `agent_metrics` rows |

### Concurrency rules (FNFR-08)

- Max 4 runs total running simultaneously
- Max 2 `opus` runs simultaneously
- Admission check runs after claim; re-queues if caps exceeded

### NATS subjects

| Subject pattern | Publisher | Consumer |
|---|---|---|
| `factory.run.status.{orgId}.{runId}` | `nats-pub.ts` | `_ws/runs.ts` → browser WS |
| `factory.crew.spec` | `adapter.ts` dispatchToCrew | `crews/main.py` |
| `factory.crew.launch` | `adapter.ts` dispatchToCrew | `crews/main.py` |
| `factory.crew.marketing-content` | `adapter.ts` dispatchToCrew | `crews/main.py` |
| `factory.crew.marketing-seo` | `workers/crew.ts`, for a monthly SEO routine | `crews/main.py` |
| `factory.crew.summary` | `workers/crew.ts` | `crews/main.py` |
| `factory.agent.msg.{orgId}.{principalId}` | `server/utils/agent-messages.ts` (IDs only) | none yet (FBR-64, [FADR-09](adr/FADR-09-agent-messaging.md)) |

JetStream is enabled on the NATS server (`--jetstream` flag in compose). Pub/sub is used today; JetStream durable consumers are available for future at-least-once delivery.

### Slack team channel (FBR-63)

Setup, the guideline for people and troubleshooting: [`runbook/slack-channel.md`](runbook/slack-channel.md).
Agent posting rules: `skills/factory-board/references/slack-channel.md`.

Outbound only. Nothing reads Slack, so a chat message can never approve or instruct anything.

| Source | Posts | Thread key | Config |
|---|---|---|---|
| `workers/slack.ts` (every 15 s) | Each new `activity` row: actor (person or agent), action, console link | `slack_threads` row per org + target | `SLACK_BOT_TOKEN`, `SLACK_CHANNEL`, `CONSOLE_URL`; per org `settings.slackChannel` |
| `factory notify` (lanes, devs), and every successful `factory card move` | A status line with agent, issue link and run ID (`FACTORY_AGENT` / `FACTORY_RUN_ID`, set by the lane launchers and the wave workflow) | Slack message metadata `werk030_issue` {repo, issue} | `FACTORY_SLACK_TOKEN`, `FACTORY_SLACK_CHANNEL` (a channel ID, so the thread lookup works); when unset, read from `FACTORY_SLACK_ENV_CMD` (`KEY=value` lines, e.g. `infisical export`) |
| GitHub app for Slack | Issues, PRs, reviews, CI | GitHub's own | `/github subscribe <owner>/<repo> issues pulls reviews comments` in the channel |

Bot scopes: `chat:write`, `channels:history` (`groups:history` for a private channel). Invite the
bot to the channel. Known limit: the worker's cursor is in memory, so activity written while the
workers are down is not posted (the `activity` table remains the record).

```bash
factory notify --issue 42 --agent qa-agent --run "$RUN_ID" "🔴 failed: AC2 returns 500 on an empty cart"
```

---

## 5 · Crews conventions

```
crews/
  main.py     FastAPI app + NATS subscriber
  auth.py     sign_message / verify_message (HMAC-SHA256)
  crews/
    spec.py   run_spec_crew(task)
    launch.py run_launch_crew(task)
    marketing.py  run_content_calendar_crew(task)
    seo.py    run_seo_check_crew(task)
```

### HMAC message format (FNFR-34)

Every inbound message must carry:

```json
{
  "run_id": "uuid",
  "timestamp": 1234567890,
  "signature": "sha256=<hex>",
  "task": { "description": "..." }
}
```

Signature: `HMAC-SHA256(secret, "{timestamp}:{run_id}:{subject}:{canonical_task_json}")` where `subject` is the crew the message is for (e.g. `factory.crew.spec`) and canonical = `json.dumps(task, sort_keys=True, separators=(',', ':'), ensure_ascii=False)`.

A message is accepted once, within 300 s. `crews/auth.py` remembers accepted signatures in its own memory, so run one copy
of the service until that moves to a shared store. Comparison: `hmac.compare_digest` (timing-safe).

### Language policy for crew outputs

- Spec drafts, task titles, card bodies → English (operator-facing)
- Launch drafts, marketing content, SEO findings → the task's `locale`, taken from the org's `locale` setting (default `en`)
- Error messages in logs → English

---

## 6 · factory conventions

`factory` is the single Rust binary for all hooks and board/GitHub scripts. Each old script is a one-line shim:

```bash
exec factory <subcommand> "$@"
```

Exit codes match factory-board semantics: `7` human merge, `8` needs-you, `9` verify config, `64` bad read, `78`/`79` halt.

Adding a command: implement in `factory-cli/src/cmd/`, register it in `factory-cli/src/main.rs` and `factory-cli/src/cmd/mod.rs`, add shim, add test in `tests/`.

Allowed dependencies: `clap`, `serde`/`serde_json`, `anyhow`, `regex`, `globset`. Ask CTO before adding anything else.

---

## 7 · Error handling

| Layer | Rule |
|---|---|
| API route | Catch unknown errors, return `{ _degraded: true }` (never `null`) |
| Auth errors | Re-throw `createError({ status: 401/403 })` |
| Workers | Log and mark run `failed`; never crash the process |
| Crews | Return `{ "error": "...", "run_id": "..." }` JSON — never 500 |
| factory | Use `anyhow::Result`; print error to stderr, exit non-zero |

---

## 8 · Testing

| Level | Tool | Location | Run with |
|---|---|---|---|
| Unit | `bun test` | `console/tests/` | `cd console && bun test tests` |
| Integration | `testcontainers` (GenericContainer postgres:16, nats:2) | `console/tests/integration/` | `cd console && bun test tests/integration` |
| E2E | Playwright's browser inside `bun test`, on the production build | `console/tests/integration/browser.test.ts` | `cd console && bun run build && bun test tests/integration/browser.test.ts` |
| Speed | `bun test` at 10,000 tasks | `console/tests/integration/speed.test.ts` | the same, with `speed.test.ts` |
| Crew evals | `crews/evals/run.py`, with a real model | `crews/evals/*/cases.json` | `cd crews && uv run python evals/run.py` |
| Hook safety | bash | `tests/run-safety.sh` | `bash tests/run-safety.sh` |
| factory unit | `cargo test` | `factory-cli/src/` | `cd factory-cli && cargo test` |
| crews | pytest | `crews/tests/` | `cd crews && uv run pytest -m "not live"` |

Integration tests use real containers — no mocks for Postgres or NATS. Start containers with `Wait.forLogMessage('ready', 2)` for Postgres (second occurrence = fully ready).

---

## 9 · Dev environment

```bash
# 1. Start infrastructure (postgres, nats, zitadel, crews, mailpit)
docker compose up -d

# 2. First-time setup
cp console/env.example console/.env
# Fill: SESSION_SECRET, RUN_TOKEN_SECRET (32-byte random hex)
# ZITADEL_ISSUER is pre-filled for dev; set ZITADEL_CLIENT_ID (see console/env.example)

# 3. Migrate DB
cd console && bun run db:migrate

# 4. Run console (port 3000)
bun run dev

# 5. Run workers (separate terminal)
bun run workers:dev
```

ZITADEL dev settings (issuer, client ID, admin sign-in) are in `console/env.example`. The client ID
belongs to your local ZITADEL instance: copy it from the ZITADEL console after the first start.

Infisical (optional secrets service): `docker compose --profile infisical up -d` → `http://localhost:8085`

Mailpit (dev email): `http://localhost:8025`

---

## 10 · Cross-cutting rules

1. **One home per fact.** GitHub owns code, dev cards, PRs. Postgres owns orgs, agents, approvals, budgets, audit log.
2. **No JWT downstream.** The BFF uses HMAC-signed service calls; never forwards the user's ZITADEL token.
3. **Agents are principals.** `principals.kind = 'human' | 'agent'`. An approval requiring a human checks `kind`.
4. **Tenant isolation.** Every table has `orgId`. Every query filters by it. Never cross tenants.
5. **Market text in settings.** No country, currency, form of address or customer name in source. All market text lives in `orgs.settings` (TenantConfig).
6. **Console UI: English only.** The org `locale` setting only sets the language agents write content in.
7. **No Co-Authored-By** in commits.
8. **At most 2 Opus agents at a time** (FNFR-08; 3+ hit rate limits).
9. **Files under 500 lines.**
10. **Run verify commands before every push:** `bash tests/run-safety.sh` + `cd factory-cli && cargo test`.

# AGENTS.md — SoulTech Factory operating manual

> The rules of the road for this repo. Read this before changing anything.
> If a rule is unclear or wrong, open an issue. If a rule is missing, add it.

---

## What this repo is

The **SoulTech Factory** is the single system where SoulTech's people set goals and approve,
and agents do the work — for every product. Business requests become specs. Specs become
tested pull requests. Merged PRs become launch content. People own the decisions; agents own the execution.

This is the factory's own repo. It is **not** a product repo. It builds and operates the
infrastructure that runs agents in product repos (`soultech-marketplace-web`,
`soultech-marketplace-agents`, and future orgs).

**Current state (27 Nov 2026):** Phase 4.0 done (PR #4 open on `phase-3-crews`). Console login via ZITADEL OIDC (PKCE) is working locally — full flow tested. Phase 4.1 blocked on Minga + AWS Bedrock. Phase 4.2 (second org) starts after Gate G1.

---

## Three processes

```
console/server   Nuxt 4 / Nitro BFF — API, auth, webhooks, WebSocket      :3000
console/workers  Bun process — queue, runs, routines, budgets, GitHub sync
crews/           FastAPI + crewAI — spec, launch, marketing, SEO crews     :8001

factory-cli/             Rust binary — guard hooks, board scripts (not a process)
```

They share one Postgres database and one NATS server (JetStream enabled).
ZITADEL at `:8080` handles human auth. Workers and crews communicate over NATS with HMAC-signed payloads.

---

## Verify commands (run before every push)

```bash
# Hook safety (factory-board lanes)
bash tests/run-safety.sh

# factory unit tests
cd factory-cli && cargo test

# Console unit + integration tests
cd console && bun test tests

# Integration tests (need Docker running)
cd console && bun test tests/integration

# E2E tests (need running server)
cd console && playwright test

# crews linting + tests
cd crews && uv run ruff check . && uv run pytest -m "not live"
```

The safety suite must be green before every merge. `cargo test` and `bun test tests` are the
minimum for every code change.

---

## The hard rules

### 0 · This repo never touches product repos directly

Never commit to `soultech-marketplace-web`, `soultech-marketplace-agents`, `discover-stc-*`, or any
product repo from here. Agents open PRs in product worktrees through the GitHub App bot — no direct pushes.
**Ask the CTO before any GitHub write outside this repo, including creating repos or Projects.**

### 1 · No market text in code

No hardcoded country names, currency symbols, forms of address, or customer or product names in code, routes, or prompts.
All market text lives in `orgs.settings` (TenantConfig). The factory is multi-tenant from day one.

### 2 · The BFF never passes the user's JWT downstream

The Nitro BFF validates the user's ZITADEL session and calls downstream services with HMAC-signed
headers. The user's access token never leaves the BFF. See `console/server/utils/` for `signedProxyHeaders`.

### 3 · Agents are principals; a human approves every consequential action

`principals.kind = 'human' | 'agent'`. Approvals that policy reserves for a human check `kind`.
An agent that needs a human decision sets `task.status = 'needs-you'` and creates an `approval_request`.
Agents never publish, approve in a human's place, or act outside tasks, comments, PRs and approvals.

### 4 · One home per fact (FRN-01)

GitHub owns code, dev cards, PRs. Postgres owns orgs, agents, approvals, budgets, routines, runs, audit log.
Never duplicate state between GitHub and Postgres beyond what the sync job explicitly mirrors.

### 5 · Every org is a tenant; never cross tenants

Every table has `org_id`. Every query filters by it. A route that returns data for org A must never
return data for org B, even if the principal is a member of both. `requireOrgMember(event, org.id)` enforces this.

### 6 · API routes: return `{ _degraded: true }` on 5xx, never null

Every `defineEventHandler` wraps its logic in `try/catch`. Unknown errors return `{ _degraded: true }`.
HTTP errors (401, 403, 404) are re-thrown. This is FNFR-04 — the console must keep working in read mode
even when a downstream call fails.

### 7 · HMAC-sign all BFF → crews calls (FNFR-34)

Every NATS message and HTTP call from workers to `crews/` carries a HMAC-SHA256 signature.
Format: `sha256=hex(HMAC(secret, "{timestamp}:{run_id}:{canonical_task_json}"))`. Replay window: 300 s.
Never compare signatures with `==`; use `hmac.compare_digest` (Python) or `timingSafeEqual` (Node).

### 8 · Concurrency caps (FNFR-08)

Max 4 agent runs simultaneously. Max 2 `opus` runs simultaneously. The admission check in `workers/queue.ts`
enforces this. Never start a run that would exceed the cap — re-queue it instead.

### 9 · Budget is a hard stop (FNFR-51)

If `checkBudget()` returns `'hard-stop'`, the run must not start. If it returns `'warning'` (≥ 80%),
log the warning and proceed. Record spend with `recordBudgetSpend()` after every completed run.

### 10 · The audit log is append-only (FNFR-38)

Never UPDATE or DELETE rows in the `activity` table. Corrections go in new rows.

### 11 · Secrets never in git

Never commit `.env`, credentials, PEM keys, or any real secret. Dev secrets live in `console/.env`
(gitignored). Production secrets come from Infisical. `env.example` files use only placeholder values.

### 12 · factory dependencies are locked (FADR-07)

`factory-cli/` uses only: `clap`, `serde`/`serde_json`, `anyhow`, `regex`, `globset`. It shells out to `gh` and `git`.
No `tokio`, no GitHub SDK. Ask the CTO before adding any dependency to `Cargo.toml`.

### 13 · Don't install or run Paperclip

The CTO runs the Paperclip pilot separately. This repo uses `@paperclipai/adapter-claude-local` as an
npm package only. Never copy Paperclip's source or start its server from here.

### 14 · At most 1–2 Opus subagents at a time

3 or more Opus agents in parallel hit rate limits (429). Stay within the cap.

### 15 · Commits are short — no Co-Authored-By

Commit message: what changed and why. One or two sentences. No `Co-Authored-By` trailer ever.
Lane commits will carry `Factory-Run: <run_id>` once Phase 1 adds it.

### 16 · Files stay under 500 lines

Split before you hit 500. The codebase map at the bottom of CLAUDE.md reflects the current
module structure — update it after adding new files.

### 17 · AI-first artifacts with human notes

Every artifact is structured for AI agents first, with human context second:

**Code:**
- Functions under 50 lines with single responsibility
- Type signatures explicit (no `any`, no implicit returns)
- Comments explain **why**, not what

**Documentation:**
- Structured markdown with consistent heading hierarchy
- Code blocks tagged with language
- Cross-references use exact file paths or ticket IDs (`#123`)

**Issues/PRs:**
- Use templates with structured sections (Outcome, Acceptance, Risk, Lane, Evidence)
- Acceptance criteria are testable conditions, not vague goals
- Link related work by number, not "see above"

**Comments:**
- Decisions include rationale: "Using X because Y (rejected Z: reason)"
- Status updates use markers: `✓ done`, `⚠️ blocked`, `🔴 failed`

**Human notes:** When agents don't need context but humans do (politics, history, feelings), add `## For Humans` or `<!-- Human context: ... -->`.

---

## Change lanes

Every change to a product repo is classified before it starts. The classification determines who reviews and when it can reach production.

| Lane | What belongs here | Review |
|---|---|---|
| 🟢 **Green** | Screens, text, copy fixes, tests, demos with invented data | CI green + user testing; nobody waits |
| 🟡 **Yellow** | New features, no money / personal data / access changes | To staging immediately; another person reviews within 48 h; production with product owner OK |
| 🔴 **Red** | DB schema, access control, personal data, money, secrets, infra, new vendors | Another person reviews **before** production |

Red changes do not block green/yellow work. If a 48 h review window ends without an answer, the product owner decides in writing (risk accepted, rollback, reviewer after the fact). An agent classifies its work in the PR description (`Lane: green/yellow/red`) and lists every red path it touches.

---

## Console (`console/`) rules

### Route structure
```
server/api/orgs/[slug]/…   org-scoped routes
server/api/me/…            session-scoped routes
server/api/auth/…          public (bypassed by auth middleware)
server/api/github/…        public webhook (verified by HMAC)
server/routes/_ws/…        WebSocket handlers
```

### Route handler pattern
```ts
export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select().from(orgs).where(eq(orgs.slug, event.context.params!.slug))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)   // before any write
    // ... logic ...
    return result
  } catch (err: unknown) {
    if ((err as { status?: number }).status) throw err
    return { _degraded: true }
  }
})
```

### Database schema rules
- All PKs: `uuid().primaryKey().defaultRandom()`
- All tables: `org_id` + `created_at`; mutable tables add `updated_at`
- Money: `numeric(10, 6)` for cost, `numeric(10, 4)` for limits
- Enums: `text(..., { enum: [...] })` — no Postgres enum type
- Migrations: `bun run db:generate` → `bun run db:migrate`; never hand-edit migration files

### Session cookie
Sealed (encrypted and signed) with h3 sessions in `server/utils/session.ts`; `SESSION_SECRET` must be at
least 32 characters or sign-in fails. It holds identity only: no tokens, no org list. `httpOnly`,
`sameSite: lax`, `secure` in production. Local dev without a cookie acts as the `dev-zitadel-id` user,
who sees only orgs it is a member of (create one in the UI). That bypass is compiled out of production builds.

### Org authorization
`server/middleware/org.ts` guards every `/api/orgs/:slug/**` route: non-members get 404, viewers can't write,
and `event.context.member` / `session.principalId` carry the caller's identity. Routes add stricter roles with
`requireOrgMember(event, org.id, 'owner')`. IDs taken from a request body must be checked against the org.
WebSocket handlers skip HTTP middleware and must check membership themselves.

---

## Workers (`console/workers/`) rules

Workers run as `bun workers/index.ts` — a separate process from the Nuxt server.

### Queue flow
```
claimNextRun()          FOR UPDATE SKIP LOCKED — atomic, no double-claim
admissionCheck()        concurrency cap · agent paused · budget hard-stop
executeRun()            shells out to adapter; records tokens and cost
finish (done/failed)    updates run status; calls recordBudgetSpend; publishes NATS status
```

### NATS subjects
```
factory.run.status.{orgId}.{runId}   workers → browser WebSocket
factory.crew.spec                     workers → crews (HMAC-signed)
factory.crew.launch                   workers → crews (HMAC-signed)
factory.crew.marketing-content        workers → crews (HMAC-signed)
factory.crew.marketing-seo            workers → crews (HMAC-signed)
```

---

## Crews (`crews/`) rules

- Crews are woken by NATS messages from workers. Every inbound message is HMAC-verified before processing.
- If the signature is invalid or stale, return `{"error": "unauthorized", "run_id": ...}` — never 500.
- Language of crew outputs: spec/task titles → English; launch drafts, marketing content, SEO findings → es-419.
- Never write to Postgres directly. The crew returns a result dict; workers record the outcome.
- FastAPI's `/health` returns `{"status": "ok", "service": "crews"}`. Workers poll it on startup.

---

## factory (Rust) rules

- One entry point: `factory <subcommand> [args]`. Every old script is a one-line shim: `exec factory <subcommand> "$@"`.
- Exit codes are semantic: 7 human merge, 8 needs-you, 9 verify config, 64 bad read, 78/79 halt.
- Adding a command: implement in `factory-cli/src/cmd/`, add to `factory-cli/src/cmd/run.rs`, create shim, add test.
- All tests in `tests/`: run with `bash tests/run-safety.sh` (offline suite, no network).

---

## Dev environment quick start

```bash
# 1. Start infrastructure (postgres, nats, zitadel, crews, mailpit)
docker compose up -d

# 2. First time only
cp console/env.example console/.env
# Fill: SESSION_SECRET and RUN_TOKEN_SECRET (32-byte random hex)
# ZITADEL_ISSUER and CLIENT_ID are pre-filled for dev

cd console && bun run db:migrate

# 3. Run console (port 3000)
cd console && bun run dev

# 4. Run workers (separate terminal)
cd console && bun run workers:dev
```

ZITADEL dev credentials:
- Admin: `zitadel-admin@zitadel.localhost` / `RootPassword1!`
- Project: SoulTech Factory (ID `401438181607604230`)
- App: console PKCE — `CLIENT_ID: 401438324918648838`

Infisical (optional): `docker compose --profile infisical up -d` → `http://localhost:8085`
Mailpit (email): `http://localhost:8025`
NATS monitoring: `http://localhost:8222`

---

## Documentation map

| Doc | What it holds | Read when |
|---|---|---|
| `docs/01-BRD.md` | Business requirements `FBR-xx`, goals, decisions D1–D6 | Before deciding what the factory does |
| `docs/02-NFR.md` | Quality targets `FNFR-xx` and baselines | Before designing a phase |
| `docs/03-DELIVERY-PLAN.md` | Architecture, ADRs `FADR-xx`, phases, risks, **progress (§8)** | Before planning or building anything |
| `docs/04-SOULTECH-CONTEXT.md` | Roles, products, verify commands, non-negotiable rules | Always |
| `docs/06-ARCHITECTURE.md` | Stack, DB conventions, auth patterns, testing matrix | Before adding code |
| `docs/07-STACK-BLUEPRINT.md` | Canonical tech choices across all SoulTech products | Before adding a dependency |

---

## Skills (invoke with `/skill-name`)

Skills in `.claude/skills/` that are relevant to this repo. Load before starting the work they describe.

| Skill | Stack area | Load when |
|---|---|---|
| `nuxt` | Console — Nuxt 4 / Nitro BFF | Any server route, middleware, composable, h3 work |
| `vue` | Console UI — Vue 3 Composition API | Any `.vue` file, props/emits, reactivity, composables |
| `vueuse` | Console composables | Before writing a custom composable — it may already exist |
| `vite` | Build — Nuxt uses Vite 8 internally | `nuxt.config.ts`, build issues |
| `vitest` | Tests — console uses Bun test (same API) | Writing unit/integration tests for `console/` |
| `postgresql-code-review` | DB — Postgres 16, Drizzle ORM | Any schema change, migration, or SQL query |
| `zitadel` | Auth — ZITADEL v4.20.6 OIDC | ZITADEL API calls, user/org/app management |
| `injection-defense` | Security — agents process untrusted content | Before any agent acts on fetched page, issue body, or webhook payload |
| `code-review` | Quality — PR review gate | Before merging any branch |
| `factory-board` | Pipeline — the factory delivery loop | Delivery pipeline, board management |
| `factory-build` | Pipeline — build lane | Dispatching spec items to code |
| `factory-collect` | Pipeline — triage | Finding bugs from logs, PRs, architecture |
| `factory-qa` | Pipeline — QA lane | Running QA on a PR |
| `factory-review` | Pipeline — review + merge gate | PR readiness review |
| `git-sync` | Git — commit + push one-step | "commit and push", sync branch |
| `testing-strategy` | Tests — planning | Designing test coverage for a new feature |

**Not relevant here:** `nuxt-better-auth` (we use ZITADEL), `shadcn`/`reka-ui` (we use `@nuxt/ui` v3), `pnpm` (we use Bun), `nuxt-content` (no CMS), `nuxt-modules` (not publishing modules).

---

## What this repo is NOT

- **Not a product.** It doesn't serve end-users. It serves the CTO, engineers, the commercial lead and the marketing team.
- **Not a Paperclip clone.** The adapter is an npm package. This repo owns the console, workers, crews and factory.
- **Not the product repos.** Never commit to marketplace or discover-stc from here.
- **Not a Fastify app.** The BFF is Nitro. There is no Fastify anywhere in this repo.
- **Not a monorepo.** One repo; each product lives in its own repo.

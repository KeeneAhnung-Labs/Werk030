# External Integrations

**Analysis Date:** 2026-11-30

## APIs & External Services

**Source control / board (GitHub):**
- GitHub REST API - called with raw `fetch` (no SDK) to `https://api.github.com`
  - App installation tokens: `console/server/utils/github-token.ts` (`/app/installations/{id}/access_tokens`)
  - Issue creation: `console/server/api/orgs/[slug]/requests/business.post.ts`, `marketing.post.ts`
  - Duplicate search: `business.post.ts` (`/search/issues`)
  - Comments: `console/server/api/orgs/[slug]/tasks/[id]/handoff.post.ts`
  - Labels on approval: `console/server/api/orgs/[slug]/approvals/[id]/decide.post.ts`, `console/server/api/me/approvals/[id]/decide.post.ts`
  - Sync job (open issues/PRs, `per_page=100`): `console/workers/github-sync.ts`
  - Auth: `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`
- `gh` and `git` CLIs - shelled out by `factory-cli/` and root `scripts/`

**LLM:**
- Anthropic API - `anthropic` Python SDK in crews (`crews/`); auth `ANTHROPIC_API_KEY`
- Claude Code CLI (`claude -p`) - run executor fallback in `console/workers/adapter.ts`, forced by `ADAPTER_FALLBACK_CLAUDE_P=true`
- `@paperclipai/adapter-claude-local` - dynamic import in `console/workers/adapter.ts`; not in `console/package.json`, so the fallback is the effective path

**Internal service (crews):**
- Workers -> crews over HTTP `POST ${CREWS_URL}/run` (default `http://localhost:8001`, 300 s timeout) in `console/workers/adapter.ts`, HMAC-signed body `{run_id, timestamp, signature, task}`; verification in `crews/auth.py`
- Crews also subscribe on NATS `factory.crew.{spec,launch,marketing-content,marketing-seo}` and publish `factory.crew.result.{run_id}` (`crews/main.py`)
- Auth: `CREWS_SERVICE_SECRET`

## Data Storage

**Databases:**
- PostgreSQL 16 (`postgres:16-alpine`)
  - Connection: `DATABASE_URL`
  - Client: Drizzle ORM + `postgres` driver (`console/server/db/index.ts`, schema `console/server/db/schema.ts`, migrations `console/server/db/migrations/`)
  - Also the run queue (`FOR UPDATE SKIP LOCKED`, `console/workers/queue.ts`)

**Messaging:**
- NATS 2 with JetStream (`nats:2-alpine`), `NATS_URL` (default `nats://localhost:4222`)
  - `factory.wake` - published by `console/server/api/orgs/[slug]/tasks/[id]/assign.post.ts`, consumed in `console/workers/index.ts`
  - `factory.run.status.{orgId}.{runId}` - published by `console/workers/nats-pub.ts`, bridged to browser by `console/server/routes/_ws/runs.ts`

**File Storage:**
- Local/DB only; attachment handling in `console/server/utils/attachments.ts`

**Caching:**
- None in the app (Redis 7 runs only for the optional Infisical profile in `docker-compose.yml`)

## Authentication & Identity

**Auth Provider:**
- ZITADEL v4.20.6 (self-hosted, `:8080`), dev config `docker/dev/zitadel.yaml`, `docker/dev/zitadel-steps.yaml`
  - Implementation: `openid-client` v5 OIDC with PKCE (`console/server/api/auth/`); sealed h3 session cookie in `console/server/utils/session.ts`
  - Env: `ZITADEL_ISSUER`, `ZITADEL_CLIENT_ID`, `ZITADEL_CLIENT_SECRET` (optional), `SESSION_SECRET`
  - Org authorization: `console/server/middleware/org.ts`, `console/server/utils/member.ts`, `rbac.ts`, `access.ts`
- Run tokens for agent runs: `console/workers/run-token.ts` (`RUN_TOKEN_SECRET`)

## Monitoring & Observability

**Error Tracking:**
- None

**Logs:**
- stdout/console logging; Python `logging` in `crews/main.py`. Metrics helper `console/workers/metrics.ts`. Prometheus/Loki/Grafana listed as lab, not deployed (`docs/08-TECHNOLOGY-REGISTER.md`)
- Health: `console/server/api/health.get.ts`, crews `GET /health`

## CI/CD & Deployment

**Hosting:**
- Self-hosted Docker Compose (`docker-compose.staging.yml`, `docker-compose.prod.yml`), images from `docker/Dockerfile.*`

**CI Pipeline:**
- None in repo (no `.github/workflows/`). Root `workflows/` holds lane workflow templates, not CI for this repo

## Environment Configuration

**Required env vars:**
- See `console/env.example` and `crews/env.example`; critical: `DATABASE_URL`, `NATS_URL`, `SESSION_SECRET`, `RUN_TOKEN_SECRET`, `CREWS_SERVICE_SECRET`, `ZITADEL_ISSUER`, `ZITADEL_CLIENT_ID`, `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`, `GLOBAL_DAILY_SPEND_CAP_USD`

**Secrets location:**
- Dev: `console/.env` (gitignored). Staging/prod: Infisical (`infisical/infisical:v0.165.0` server profile in dev compose; `infisical/cli` agent in staging/prod compose)
- Guard hooks block secret commits: `hooks/guard-secrets.py`, `hooks/guard-key-literals.py`

## Email

- SMTP via `nodemailer` (`console/server/utils/email.ts`); env `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`. Dev catches mail in Mailpit (`:8025`)

## Webhooks & Callbacks

**Incoming:**
- `POST /api/github/webhook` - `console/server/api/github/webhook.post.ts`; verifies `x-hub-signature-256` with HMAC-SHA256 + `timingSafeEqual` against `GITHUB_WEBHOOK_SECRET`
- WebSocket `/_ws/runs` - `console/server/routes/_ws/runs.ts` (checks membership itself)

**Outgoing:**
- GitHub REST calls listed above; no other outbound webhooks

---

*Integration audit: 2026-11-30*

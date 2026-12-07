---
id: 2026-11-27-technology-register
type: reference
title: "Werk030 — Technology register"
created: 2026-11-27
updated: 2026-11-30
status: current
---

# Werk030 — Technology register

One row per tool. Rings: **lab** → **staging** → **production**.
The author of a tool never approves moving it up a ring.
Production requires every column filled, a security review, and a tested exit.
"Owner" is a role: the factory owner (`01-BRD.md` §4.1) unless the team names another.
**Pinned version** is the floor a tool must meet. Exact versions live in the committed lockfiles
(`console/bun.lock`, `factory-cli/Cargo.lock`, `crews/uv.lock`) and, for CI tools, in
`.github/workflows/ci.yml` (FNFR-37).

| Tool | Owner | License | Pinned version | Ring | Problem it solves | Simpler alternative | Exit tested | Who else can run it | Approved by / date |
|---|---|---|---|---|---|---|---|---|---|
| **PostgreSQL 16** | Factory owner | PostgreSQL | `postgres:16-alpine` | production | Durable state, queue (`FOR UPDATE SKIP LOCKED`) | SQLite (single-process only) | pg_dump restore drill (Phase 4.1, not done) | Any engineer with Docker | FADR-03 / 25 Nov 2026 |
| **NATS + JetStream** | Factory owner | Apache 2.0 | `nats:2-alpine` | production | Pub/sub between processes; run status to the browser | Postgres LISTEN/NOTIFY (no browser push) | Restart test in compose | Any engineer with Docker | FADR-03 / 25 Nov 2026 |
| **ZITADEL v4** | Factory owner | Apache 2.0 | `ghcr.io/zitadel/zitadel:v4.20.6` | production | Human OIDC auth (PKCE) | A hosted identity SaaS (data leaves your control) | Auth bypass with mock session in tests | Any engineer with Docker | FADR-06 / 25 Nov 2026 |
| **Infisical** | Factory owner | MIT (self-hosted) | `infisical/infisical:v0.165.0` | staging | Secrets management; env injection | sops+age (no UI, harder key rotation) | Manual env fallback | Any engineer with Docker | 27 Nov 2026 |
| **Nuxt 4** | Factory owner | MIT | `^4.0.0` | production | Full-stack Vue framework; Nitro BFF built in | Next.js (React) | Static export; replace Nitro with Express | Any Bun or Node engineer | FADR-02 / 25 Nov 2026 |
| **Bun** | Factory owner | MIT | `1.2+` | production | Fast runtime and package manager for the console | Node 22 (slower installs, no native WS) | `NODE_OPTIONS=--experimental-vm-modules node` | Any engineer | 25 Nov 2026 |
| **Drizzle ORM** | Factory owner | Apache 2.0 | `^0.44.0` | production | Type-safe SQL for Postgres; migrations | Prisma (heavier, different migration model) | Raw `postgres` driver queries | Any TypeScript engineer | FADR-08 / 30 Nov 2026 |
| **croner** | Factory owner | MIT | `^11.0.1` | lab | Next run time of a routine's cron schedule | `Bun.cron.parse` (not available to the Node server) | Replace `console/shared/cron.ts` | Any TypeScript engineer | Pending owner / 7 Dec 2026 |
| **FastAPI** | Factory owner | MIT | `>=0.115.0` | production | Python HTTP framework for crews | Flask (less validation), Django (too heavy) | uvicorn + raw ASGI | Any Python engineer | FADR-05 / 25 Nov 2026 |
| **crewAI** | Factory owner | MIT | `>=1.0.0` | production | Multi-agent orchestration for non-code crews | LangChain (more complex), custom loops | Remove the crew wrapper; call the model API directly | Any crewAI engineer | FADR-05 / 25 Nov 2026 |
| **Rust (`factory` CLI)** | Factory owner | MIT | stable (`Cargo.lock` pinned) | production | Guard hooks and board scripts; one small binary | Python (too slow per call) | Bash shims already exist | Any Rust engineer | FADR-07 / 25 Nov 2026 |
| **openid-client v5** | Factory owner | MIT | `^5.7.0` | production | PKCE OIDC flow with ZITADEL | Passport.js (Express-coupled) | Use ZITADEL's own redirect flow | Any Node engineer | 27 Nov 2026 |
| **nuxt-nats** | Factory owner | MIT | `^0.1.0` | production | NATS in the Nitro server and browser WS | Manual nats.js setup | Direct `@nats-io/transport-node` | Any Nuxt engineer | 27 Nov 2026 |
| **Tailwind CSS** | Factory owner | MIT | `^3.x` (via @nuxt/ui) | production | Utility-first CSS | CSS modules (more verbose) | Plain CSS | Any frontend engineer | 27 Nov 2026 |
| **@nuxt/ui v3** | Factory owner | MIT | `^3.0.0` | production | Component library (reka-ui / Radix Vue) | shadcn-vue | Build custom components | Any Vue engineer | 27 Nov 2026 |
| **Testcontainers** | Factory owner | Apache 2.0 | `^10.0.0` | production | Real Postgres + NATS in integration tests | Mocks (hide real DB behaviour) | Remove the integration test tier | Any engineer with Docker | 27 Nov 2026 |
| **Playwright** | Factory owner | Apache 2.0 | `^1.49.0` | staging | Browser E2E tests | Cypress (slower, different model) | Manual smoke testing | Any engineer | 25 Nov 2026 |
| **Mailpit** | Factory owner | MIT | `axllent/mailpit:latest` | lab | Catch dev email; web UI at :8025 | MailHog (arm64 issues) | Remove from compose; set real SMTP | Any engineer with Docker | 27 Nov 2026 |
| **Docker Compose** | Factory owner | Apache 2.0 | bundled with Docker | production | Run all services locally and in production | Kubernetes (too complex at this scale) | Systemd units per service | Any engineer with Docker | 25 Nov 2026 |
| **Prometheus + Loki + Grafana** | Factory owner | Apache 2.0 / AGPL 3.0 | Grafana Alloy latest | lab | Metrics, logs, dashboards | A hosted monitoring SaaS (cost, data leaves your control) | Manual log search | Any engineer with Docker | Phase 4.1 — not yet deployed |
| **Slack (Web API, bot token)** | Factory owner | Proprietary SaaS | Web API `chat.postMessage`, `conversations.history` | lab | Team channel for activity and lane status (FBR-63) | Email to each person (no shared view) | Unset `SLACK_BOT_TOKEN` / `FACTORY_SLACK_TOKEN`: posting stops, nothing else changes | Any engineer with a Slack workspace | 2 Dec 2026 — pending owner approval |
| **OPA (Open Policy Agent)** | Factory owner | Apache 2.0 | latest stable | lab — not evaluated at runtime | Declarative policy (RBAC + ABAC) as a decision point | Inline `requireOrgMember()` (current; no Rego) | Keep inline TS RBAC | Any engineer | Phase 4.3 — planned |
| **GitHub Actions (hosted runners)** | Factory owner | Proprietary SaaS | runners `macos-15`, `ubuntu-24.04-arm`; actions pinned by commit SHA in `ci.yml` | lab | CI on macOS arm64 and Linux arm64 (FNFR-74) | Run `tests/run-safety.sh` by hand before each push | Delete `.github/workflows/ci.yml`; the verify commands in `AGENTS.md` still run locally | Any engineer with repo admin | 6 Dec 2026 — pending owner approval |
| **gitleaks** | Factory owner | MIT | release pinned with its checksum in `ci.yml` | lab | Secret scan of the full git history in CI (FNFR-37, AGENTS.md rule 11) | `hooks/guard-secrets` only checks edits made by an agent | Remove the CI step; the hook still blocks agent edits | Any engineer | 6 Dec 2026 — pending owner approval |
| **cargo-audit** | Factory owner | Apache 2.0 / MIT | version pinned in `ci.yml` | lab | Known-advisory check of `factory-cli/Cargo.lock` | `cargo deny` (larger config) | Remove the CI step | Any Rust engineer | 6 Dec 2026 — pending owner approval |
| **bun audit** | Factory owner | MIT (part of Bun) | Bun version pinned in `ci.yml` | lab | Known-advisory check of `console/bun.lock` | `osv-scanner` (another binary) | Remove the CI step | Any engineer | 6 Dec 2026 — pending owner approval |
| **pip-audit** | Factory owner | Apache 2.0 | set by `crews/uv.lock` (dev group) | lab | Known-advisory check of the crews environment | `safety` (needs an account for full data) | Remove the CI step | Any Python engineer | 6 Dec 2026 — pending owner approval |
| **uv** | Factory owner | MIT / Apache 2.0 | image digest in `docker/Dockerfile.crews`; `crews/uv.lock` | lab | Lockfile and locked install for `crews/` (FNFR-37) | pip-tools (two files, no cross-platform lock) | `pip install -r` from an exported requirements file | Any Python engineer | 6 Dec 2026 — pending owner approval |
| **ruff** | Factory owner | MIT | set by `crews/uv.lock` (dev group) | lab | Lint for `crews/` | flake8 plus isort (two tools) | Remove the CI step | Any Python engineer | 6 Dec 2026 — pending owner approval |

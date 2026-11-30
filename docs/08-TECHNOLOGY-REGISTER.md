---
id: 2026-11-27-technology-register
type: reference
title: "SoulTech Factory — Technology register"
created: 2026-11-27
status: current
---

# SoulTech Factory — Technology register

One row per tool. Rings: **lab** → **staging** → **production**.
The author of a tool never approves moving it up a ring.
Production requires every column filled, a security review, and a tested exit.

| Tool | Owner | License | Pinned version | Ring | Problem it solves | Simpler alternative | Exit tested | Who else can run it | Approved by / date |
|---|---|---|---|---|---|---|---|---|---|
| **PostgreSQL 16** | CTO | PostgreSQL | `postgres:16-alpine` | production | Durable state, queue (`FOR UPDATE SKIP LOCKED`) | SQLite (single-process only) | pg_dump restore drill (Phase 3.2) | Any engineer with Docker | FADR-03 / 25 Nov 2026 |
| **NATS + JetStream** | CTO | Apache 2.0 | `nats:2-alpine` | production | Pub/sub between processes; run-status to browser | Postgres LISTEN/NOTIFY (no browser push) | Restart test in compose | Any engineer with Docker | FADR-03 / 25 Nov 2026 |
| **ZITADEL v4** | CTO | Apache 2.0 | `ghcr.io/zitadel/zitadel:v4.20.6` | production | Human OIDC auth (PKCE) | Auth0 / Clerk (SaaS, data outside EU) | Auth bypass with mock session in tests | Any engineer with Docker | FADR-06 / 25 Nov 2026 |
| **Infisical** | CTO | MIT (self-hosted) | `infisical/infisical:v0.165.0` | staging | Secrets management; env injection | sops+age (no UI, harder key rotation) | Manual env fallback | Any engineer with Docker | 27 Nov 2026 |
| **Nuxt 4** | CTO | MIT | `^4.0.0` | production | Full-stack Vue framework; Nitro BFF built in | Next.js (React, different team skill) | Static export; replace Nitro with Express | Any Bun+Node engineer | FADR-02 / 25 Nov 2026 |
| **Bun** | CTO | MIT | `1.2+` | production | Fast runtime + package manager for console | Node 22 (slower installs, no native WS) | `NODE_OPTIONS=--experimental-vm-modules node` | Any engineer | 25 Nov 2026 |
| **Drizzle ORM** | CTO | Apache 2.0 | `^0.44.0` | production | Type-safe SQL for Postgres; migrations | Prisma (heavier, different migration model) | Raw `postgres` driver queries | Any TypeScript engineer | 4 Jan 2026 |
| **FastAPI** | CTO | MIT | `>=0.115.0` | production | Python HTTP framework for crews | Flask (less validation), Django (too heavy) | uvicorn + raw ASGI | Any Python engineer | FADR-05 / 25 Nov 2026 |
| **crewAI** | CTO | MIT | `>=1.0.0` | production | Multi-agent orchestration for non-code crews | LangChain (more complex), custom loops | Remove crew wrapper; call Anthropic directly | Any crewAI engineer | FADR-05 / 25 Nov 2026 |
| **Rust (factory)** | CTO | MIT | stable (Cargo.lock pinned) | production | Guard hooks and board scripts; zero-dep binary | Python (too slow per-call) | Bash shims already exist | Any Rust engineer | FADR-07 / 25 Nov 2026 |
| **openid-client v5** | CTO | MIT | `^5.7.0` | production | PKCE OIDC flow with ZITADEL | Passport.js (Express-coupled) | Use ZITADEL's own redirect flow | Any Node engineer | 27 Nov 2026 |
| **nuxt-nats** | CTO | MIT | `^0.1.0` | production | NATS integration in Nitro server and browser WS | Manual nats.js setup | Direct `@nats-io/transport-node` | Any Nuxt engineer | 27 Nov 2026 |
| **Tailwind CSS** | CTO | MIT | `^3.x` (via @nuxt/ui) | production | Utility-first CSS | CSS modules (more verbose) | Plain CSS | Any frontend engineer | 27 Nov 2026 |
| **@nuxt/ui v3** | CTO | MIT | `^3.0.0` | production | Component library (reka-ui / Radix Vue) | shadcn-vue (marketplace uses this; migration path) | Build custom components | Any Vue engineer | 27 Nov 2026 |
| **Testcontainers** | CTO | Apache 2.0 | `^10.0.0` | production | Real Postgres + NATS in integration tests | Mock/stub (masks real DB behaviour) | Remove integration tests tier | Any engineer with Docker | 27 Nov 2026 |
| **Playwright** | CTO | Apache 2.0 | `^1.49.0` | staging | Browser E2E tests | Cypress (slower, different model) | Manual smoke testing | Any engineer | 25 Nov 2026 |
| **Mailpit** | CTO | MIT | `axllent/mailpit:latest` | lab | Catch dev email; web UI at :8025 | MailHog (arm64 issues) | Remove from compose; set real SMTP | Any engineer with Docker | 27 Nov 2026 |
| **Docker Compose** | CTO | Apache 2.0 | bundled with Docker Desktop | production | Orchestrate all services locally and on VPS | Kubernetes (too complex at this scale) | Systemd units per service | Any engineer with Docker | FADR standard / 25 Nov 2026 |
| **Traefik** | CTO | MIT | `traefik:v3` (planned) | lab | Reverse proxy + automatic TLS on VPS | nginx (manual cert renewal) | nginx with certbot | Any engineer | Phase 3.2 — not yet deployed |
| **AWS Bedrock eu-central-1** | CTO | Proprietary | `eu.anthropic.claude-*` | lab | LLM inference in EU; `eu.` prefix required | Direct Anthropic API (data may leave EU) | Direct Anthropic API fallback | CTO (AWS account) | Phase 3.2 — not yet wired |
| **Resend** | CTO | MIT | `resend` SDK (planned) | lab | Transactional email; replaces nodemailer | nodemailer (no deliverability infra) | SMTP with nodemailer | Any engineer | Phase 3.2 — not yet wired |
| **Prometheus + Loki + Grafana** | CTO | Apache 2.0 | Grafana Alloy latest | lab | Metrics, logs, dashboards | Datadog (SaaS cost, data outside EU) | Manual log search | Any engineer with Docker | Phase 3.2 — not yet deployed |
| **OPA (Open Policy Agent)** | CTO | Apache 2.0 | latest stable | lab | Declarative policy (RBAC + ABAC) as PDP | Inline `requireOrgMember()` (current; no Rego) | Keep inline TS RBAC | Any engineer | Phase 4 — planned |

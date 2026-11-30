---
id: 2026-11-27-stack-blueprint
type: reference
title: "SoulTech — Stack blueprint"
created: 2026-11-27
status: current
---

# SoulTech — Stack blueprint

Canonical technology choices across all SoulTech products and the factory.
Every new service picks from this list; deviations need a FADR/ADR entry and CTO sign-off.

Derived from four reference repos: `bridge-latam-workspace`, `soultech-marketplace-web`,
`soultech-marketplace-agents`, `SoulTech/docs`.

---

## Layer map

```mermaid
flowchart TB
    subgraph Client["Browser (English operator UI)"]
        UI["Nuxt 4 pages\nTailwind · shadcn-vue / @nuxt/ui\nLucide icons"]
    end

    subgraph Edge["Edge"]
        TLS["Traefik\nTLS termination · reverse proxy"]
    end

    subgraph BFF["BFF — console/server (Nitro)"]
        API["API routes\n/api/orgs · /api/agents · /api/runs…"]
        WS["WebSocket\n_ws/runs.ts (nuxt-nats)"]
        MW["Auth middleware\nsession cookie · OPA check (Phase 4)"]
    end

    subgraph Identity["Identity & Policy"]
        ZIT["ZITADEL v4\nOIDC · PKCE\nhuman auth"]
        OPA["OPA\nPolicy Decision Point\nauthz.rego · roles.rego · approval.rego\n(bridge-latam pattern → Phase 4)"]
    end

    subgraph Workers["console/workers (Bun process)"]
        Q["Queue\nFOR UPDATE SKIP LOCKED"]
        RUN["Run executor\n@paperclipai/adapter-claude-local"]
        SCHED["Routines · Budget · GitHub sync"]
    end

    subgraph Crews["crews/ (FastAPI + crewAI)"]
        SPEC["spec crew"]
        LAUNCH["launch crew (es-419)"]
        MKT["marketing crew (es-419)"]
        SEO["SEO crew (es-419)"]
    end

    subgraph LLM["LLM"]
        BEDROCK["AWS Bedrock eu-central-1\neu.anthropic.claude-haiku-4-5\neu.anthropic.claude-sonnet-4-5"]
    end

    subgraph Data["Data"]
        PG[("PostgreSQL 16\nDrizzle ORM")]
        NATS["NATS + JetStream\nfactory.run.status.*\nfactory.crew.*"]
    end

    subgraph Secrets["Secrets"]
        INF["Infisical\n(self-hosted)"]
    end

    subgraph Obs["Observability"]
        PROM["Prometheus"]
        LOKI["Loki + Alloy"]
        GRAF["Grafana"]
        SENTRY["Sentry"]
    end

    UI <-->|HTTPS| TLS
    TLS <-->|proxy| BFF
    BFF --> ZIT
    BFF --> OPA
    BFF <-->|Drizzle| PG
    BFF <-->|NATS| NATS
    Workers <-->|Drizzle| PG
    Workers <-->|NATS pub| NATS
    Workers -->|HMAC-signed NATS| Crews
    Crews --> BEDROCK
    WS <-->|NATS sub| NATS
    BFF --> INF
    Crews --> INF
    Workers --> PROM
    BFF --> SENTRY
    Crews --> SENTRY
    LOKI --> GRAF
    PROM --> GRAF
```

---

## 1 · Frontend / BFF

| Concern | Choice | Reference |
|---|---|---|
| Framework | **Nuxt 4** (`future.compatibilityVersion: 4`) | marketplace-web, factory |
| Runtime | **Bun 1.2+** | factory (requires `util.parseEnv`) |
| BFF | **Nitro** (built into Nuxt) | marketplace-web, factory |
| Styling | **Tailwind CSS v4** via `@tailwindcss/vite` | marketplace-web |
| UI components | **shadcn-vue** + **reka-ui** (marketplace) or **@nuxt/ui** (operator tools) | marketplace-web / factory |
| Icons | **lucide-vue-next** | bridge-latam, factory |
| Class utilities | **clsx** + **tailwind-merge** | bridge-latam, factory |
| Reactive NATS | **nuxt-nats** module | marketplace-web, factory |
| i18n | **@nuxtjs/i18n** | marketplace-web |
| SEO | **@nuxtjs/seo** | marketplace-web, bridge-latam |
| Auth (human) | **ZITADEL** OIDC PKCE via `openid-client` v5 | factory |
| Auth (server-to-server) | **HMAC-SHA256** signed headers (`X-SoulTech-*`) | marketplace-agents, factory |
| Session cookie | base64 JSON, `httpOnly`, `sameSite: lax`, `secure` prod-only | factory |
| Validation | **zod** | factory, marketplace-web |
| Email | **Resend** (`resend` SDK) | marketplace-agents |
| Linting / hooks | **eslint** + **lefthook** | marketplace-web, bridge-latam |

> **factory divergence today**: uses `@nuxt/ui` (reka-ui) instead of shadcn-vue; uses `nodemailer` instead of Resend; uses Tailwind v3 (via @nuxt/ui). Migration path: Resend first (Phase 3.2), UI alignment in Phase 4.

---

## 2 · Agent / AI services (Python)

| Concern | Choice | Reference |
|---|---|---|
| Framework | **FastAPI** + **uvicorn** | marketplace-agents, factory/crews |
| Package manager | **uv** | marketplace-agents |
| Agent framework | **crewAI** | marketplace-agents, factory/crews |
| LLM provider | **Anthropic via AWS Bedrock** in `eu-central-1` | marketplace-agents, product ADR-0004 |
| Model prefix | Always `eu.anthropic.*` — never `global.*`, never direct Anthropic | ADR-0004 (hard rule) |
| Models | Haiku 4.5 for conversation; Sonnet 4.5 for structured output | ADR-0004 |
| Secrets in-process | **infisicalsdk** | marketplace-agents |
| Inbound auth | HMAC-SHA256 (`X-SoulTech-*` headers, nonce, 300 s replay window) | marketplace-agents |
| Output contract | Typed `Citation[T]` with `source`; proposals are `requires_confirmation=True` | marketplace-agents |
| Observability | **Sentry** (`sentry-sdk[fastapi]`) | marketplace-agents |
| Linting | **ruff** + **mypy** (strict, `eu-central-1` prefix enforced by policy) | marketplace-agents |
| Testing | **pytest** + **pytest-asyncio** + testcontainers (integration) | marketplace-agents |

> **factory/crews today**: uses direct Anthropic key (env var). Should move to Bedrock `eu.` profile before production.

---

## 3 · Database

| Concern | Choice | Reference |
|---|---|---|
| Engine | **PostgreSQL 16** (Alpine) | all repos |
| ORM (TypeScript) | **Drizzle ORM** (`drizzle-orm` + `drizzle-kit`) | factory |
| Driver (TypeScript) | **`postgres`** (pure JS, no libpq) | factory |
| Migrations | `drizzle-kit generate` → `drizzle-kit migrate` | factory |
| Queue | **Postgres `FOR UPDATE SKIP LOCKED`** (no extra queue service) | factory, product ADR-0003 |
| Backups | Daily `pg_dump` → S3-compatible storage, 14-day retention | FNFR-23 |
| S3 client | **boto3** (Python) or MinIO SDK | marketplace-agents |

Schema conventions:
- `uuid` PKs with `defaultRandom()`
- Every table has `org_id` (tenant isolation) and `created_at`
- Mutable tables add `updated_at`; audit log is append-only
- Enums as `text(..., { enum: [...] })` — no Postgres enum type
- Money: `numeric(10, 6)` for cost, `numeric(10, 4)` for limits

---

## 4 · Messaging

| Concern | Choice | Reference |
|---|---|---|
| Broker | **NATS** with **JetStream** enabled | factory, marketplace-web |
| BFF → browser | Bun native WebSocket via `defineWebSocketHandler` (nuxt-nats) | factory |
| Workers → browser | NATS subject `factory.run.status.{orgId}.{runId}` | factory |
| BFF → crews | NATS subject `factory.crew.{task-type}` with HMAC-signed payload | factory |

---

## 5 · Auth and policy

| Concern | Choice | Reference |
|---|---|---|
| Human identity | **ZITADEL** (self-hosted, v4, PKCE for public clients) | factory, bridge-latam |
| Agent identity | Short-lived **HMAC run tokens** (factory), GitHub App installation tokens (factory) | factory |
| Authorization | **OPA** (Open Policy Agent) as PDP; Nuxt server as PEP | bridge-latam |
| OPA policy structure | `authz.rego` (allow/deny), `roles.rego` (route→role), `approval.rego` (gates) | bridge-latam |
| OPA call | `POST /v1/data/<package>/authz` with `{input: {route, roles, amr}}` | bridge-latam |
| Factory RBAC today | Inline `requireOrgMember(event, orgId, role?)` in Nitro routes | factory |

> **factory/OPA gap**: the factory uses inline TypeScript RBAC today. OPA is the target pattern (bridge-latam proved it). Migration in Phase 4: extract role rules to Rego, replace `requireOrgMember` calls with an OPA middleware, keep the same input shape.

---

## 6 · Secrets

| Concern | Choice | Reference |
|---|---|---|
| Runtime secrets | **Infisical** (self-hosted, docker compose `--profile infisical`) | factory, bridge-latam |
| Infisical SDK (Python) | `infisicalsdk` | marketplace-agents |
| Dev secrets | `.env` file from `env.example` (never committed) | all repos |
| Secret rotation policy | Rotate after every departure of anyone with access | FNFR-23 |

> **Single-server product exception**: uses sops+age (ADR-0005) — single server, different threat model. Factory and marketplace align on Infisical.

---

## 7 · Observability

| Concern | Choice | Reference |
|---|---|---|
| Metrics | **Prometheus** | bridge-latam |
| Logs | **Loki** + **Grafana Alloy** (log shipping from Docker containers) | bridge-latam |
| Dashboards | **Grafana** | bridge-latam |
| Errors | **Sentry** | marketplace-web, marketplace-agents |
| Request tracing | `X-Request-ID` middleware (JSON logs, one line per task) | marketplace-agents |

> **factory today**: no observability instrumented. Add in Phase 3.2 (VPS deploy step).

---

## 8 · Infrastructure

| Concern | Choice | Reference |
|---|---|---|
| VPS | **Hetzner CAX21** (4 vCPU / 8 GB / arm64) | factory FNFR, bridge-latam |
| Orchestration | **Docker Compose** (not Swarm/K8s at this scale) | all repos |
| Reverse proxy / TLS | **Traefik** (factory) or **nginx** (single-server product) | factory plan, bridge-latam |
| Container registry | `ghcr.io/soultech-os/*` | marketplace-agents |
| Compose structure | `docker-compose.yml` (dev, infra-only) · `docker-compose.staging.yml` · `docker-compose.prod.yml` | factory |

---

## 9 · Engineering process

| Concern | Choice | Reference |
|---|---|---|
| Monorepo | No — one repo per product (factory is one repo, marketplace-web is another) | all repos |
| Git hooks | **lefthook** (marketplace-web, bridge-latam) · factory hooks (factory) | — |
| API testing | **Bruno** (`@usebruno/cli`) | marketplace-web |
| Code review | PR-based; human approves within 48 h | factory rules |
| Commit style | Short: what changed and why. No `Co-Authored-By`. | factory rules |
| Branch protection | GitHub free plan: no env-scoped secrets, no branch protection | factory rules |

---

## 10 · What is NOT in the stack

| Technology | Status | Why |
|---|---|---|
| **Go** | Not used in any SoulTech repo | No Go files found in any reference repo. Would need a CTO ADR to introduce. |
| **Fastify** | Being strangled out | marketplace-web is migrating away (strangler-fig). Factory never used it. |
| **OpenAI / Gemini / Mistral** | Rejected | Product ADR-0004: only Anthropic via Bedrock `eu.`. Not evaluated. |
| **Redis** | Not used by factory | Infisical uses it internally; factory has no direct Redis dependency. |
| **Kubernetes** | Not planned | Docker Compose at this scale; revisit at Phase 4+ if multi-region. |
| **GraphQL** | Not used | REST + typed contracts. One product uses GraphQL only for the GitHub API (factory). |

---

## Open questions / decisions

| Question | Current default | Needs |
|---|---|---|
| Move factory crews from direct Anthropic to Bedrock `eu.`? | Direct Anthropic (dev only) | CTO confirms AWS Bedrock access; update `ANTHROPIC_API_KEY` → Bedrock creds |
| Add OPA to factory (Phase 4)? | Inline `requireOrgMember()` | Extract Rego policies from current role logic; deploy OPA sidecar |
| Migrate factory email from nodemailer to Resend? | nodemailer | Add `resend` dep, update `server/utils/email.ts` |
| Add Prometheus + Loki + Grafana to factory VPS (Phase 3.2)? | Nothing | Add observability compose service following bridge-latam pattern |

# Technology Stack

**Analysis Date:** 2026-11-30

Reference docs: `docs/06-ARCHITECTURE.md`, `docs/08-TECHNOLOGY-REGISTER.md`. Disagreements between code and those docs are listed under "Doc vs code drift" below.

## Languages

**Primary:**
- TypeScript 5.5+ - `console/` (Nuxt app `console/app/`, Nitro BFF `console/server/`, workers `console/workers/`)
- Rust (edition 2021, toolchain 1.82 in `docker/Dockerfile.cli`) - `factory-cli/` builds the `factory` binary
- Python 3.12 (`docker/Dockerfile.crews`, `python:3.12-slim` in `docker-compose.yml`) - `crews/`

**Secondary:**
- Bash and Python scripts - root lanes `scripts/factory-*.sh|py`, `hooks/guard-*.py|sh`, `tests/test-*.sh`
- Vue SFCs - `console/app/`
- Rego (planned, not evaluated at runtime) - `opa/policies/`

## Runtime

**Environment:**
- Bun 1.2 (`ARG BUN_VERSION=1.2` in `docker/Dockerfile.console`, `docker/Dockerfile.workers`); Nitro built with `NITRO_PRESET=bun`
- Python 3.12 + uvicorn for crews
- Native Rust binary (`debian:bookworm-slim` runner image)

**Package Manager:**
- Bun - lockfile `console/bun.lock` present
- uv - `crews/pyproject.toml` with `crews/uv.lock` (replaced `requirements.txt` in Phase 2)
- Cargo - `factory-cli/Cargo.lock` present

## Frameworks

**Core:**
- Nuxt `^4.0.0` - full-stack Vue app + Nitro BFF (`console/nuxt.config.ts`)
- `@nuxt/ui` `"2"` - component library (`console/package.json`)
- FastAPI `>=0.115.0` + uvicorn `>=0.32.0` - crews HTTP service (`crews/main.py`, `/health`, `/run`)
- crewAI `>=0.80.0` - multi-agent crews (`crews/crews/`)
- clap 4 (derive) - CLI parsing (`factory-cli/Cargo.toml`)

**Testing:**
- `bun test` - console unit/integration (`console/tests/`)
- testcontainers `^10.0.0` - Postgres/NATS in `console/tests/integration`
- Playwright `^1.49.0` + `@axe-core/playwright` - E2E/a11y (`console/playwright.config.ts`)
- `cargo test` - `factory-cli/`
- pytest + ruff + pip-audit - crews (declared in the `dev` group of `crews/pyproject.toml`, run via `uv run`)
- Bash suite - `tests/run-safety.sh`

**Build/Dev:**
- drizzle-kit `^0.31.0` - migrations (`console/drizzle.config.ts`, `console/server/db/migrations/`)
- vue-tsc `^2.1.0` - typecheck
- Tailwind (via @nuxt/ui) - `console/tailwind.config.ts`
- Docker multi-stage builds - `docker/Dockerfile.{console,workers,crews,cli}`
- Release profile: `strip = true`, `lto = true` (`factory-cli/Cargo.toml`)

## Key Dependencies

**Critical:**
- `drizzle-orm` `^0.44.0` + `postgres` `^3.4.0` - DB access (`console/server/db/index.ts`, `schema.ts`)
- `@nats-io/transport-node` `^3.0.0`, `nuxt-nats` `^0.1.0` - messaging (`console/workers/nats-pub.ts`, `console/server/routes/_ws/runs.ts`)
- `openid-client` `^5.7.0` - ZITADEL OIDC/PKCE
- `zod` `^3.23.0` - request validation
- `anthropic` `>=0.40.0`, `nats-py` `>=2.9.0`, `pydantic` `>=2.10.0` - crews
- `@paperclipai/adapter-claude-local` - dynamically imported in `console/workers/adapter.ts` but NOT in `console/package.json`; runs fall back to `claude -p`

**Infrastructure:**
- `nodemailer` `^6.9.0` - email (`console/server/utils/email.ts`)
- `lucide-vue-next`, `clsx` - UI helpers
- Rust: `serde`/`serde_json`, `anyhow`, `regex`, `globset` only (locked by FADR-07; ask the owner before adding)

## Configuration

**Environment:**
- Console: `console/env.example` -> `console/.env` (gitignored). Keys: `DATABASE_URL`, `ZITADEL_ISSUER`, `ZITADEL_CLIENT_ID`, `ZITADEL_CLIENT_SECRET` (empty = PKCE), `SESSION_SECRET` (>=32 chars), `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `NATS_URL`, `RUN_TOKEN_SECRET`, `GLOBAL_DAILY_SPEND_CAP_USD`, `ADAPTER_FALLBACK_CLAUDE_P`, `CREWS_SERVICE_SECRET`, `CREWS_URL`, `ANTHROPIC_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`
- Crews: `crews/env.example` - `ANTHROPIC_API_KEY`, `NATS_URL`, `CREWS_SERVICE_SECRET`, `PORT`
- Nuxt runtime config in `console/nuxt.config.ts`; public `appName` overridable via `NUXT_PUBLIC_APP_NAME`
- CLI env vars use the `FACTORY_*` prefix

**Build:**
- `console/nuxt.config.ts`, `console/drizzle.config.ts`, `console/tsconfig.json`, `console/tailwind.config.ts`, `console/playwright.config.ts`
- `docker-compose.yml` (dev), `docker-compose.staging.yml`, `docker-compose.prod.yml`

## Platform Requirements

**Development:**
- Docker + Compose (project `factory`): postgres 16, nats 2 (JetStream), ZITADEL v4.20.6, mailpit, optional Infisical profile
- Bun 1.2+, Rust stable, Python 3.12, `gh` and `git` on PATH (CLI shells out to them)

**Production:**
- Docker Compose (`docker-compose.prod.yml`): images `factory-console`, `factory-workers`, `factory-crews` tagged `${VERSION}`, plus postgres, nats, optional `infisical/cli` agent

## Doc vs code drift

- `@nuxt/ui`: register says v3 `^3.0.0`; `console/package.json` pins `"2"`.
- crewAI: register and `crews/pyproject.toml` both say `>=1.0.0`; `crews/uv.lock` resolves 1.15.50 (reconciled in Phase 2).
- crews tooling: CLAUDE.md uses `uv run ruff/pytest`; there is no `pyproject.toml`/`uv.lock`, and ruff/pytest are undeclared.
- Lockfile: `docker/Dockerfile.console` and `Dockerfile.workers` copy `bun.lockb*`, but the repo has `console/bun.lock` (text format) - `--frozen-lockfile` runs without it.
- Paperclip adapter: docs describe it as the run path; it is not an installed dependency.
- Shims: CLAUDE.md says old scripts are one-line `exec factory` shims; many `scripts/factory-*.py|sh` are still full scripts.

---

*Stack analysis: 2026-11-30*

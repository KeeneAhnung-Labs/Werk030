# SoulTech Factory

One system where SoulTech's people set goals and approve, and agents do the work — for every product.

Business requests become specs. Specs become tested pull requests. Merged PRs become launch content.
People own the decisions; agents own the execution.

**Status:** Phase 3 mostly done (3.1, 3.3, 3.4 ✓ · 3.2 deferred — waiting for Minga).
Console login via ZITADEL OIDC (PKCE) is working locally. Phase 4 starts after Gate G1.

---

## How it works

```
Commercial lead files a Business request
  → Spec agent drafts cards (crewAI)
  → Commercial lead approves cards
    → Build / QA / Review agents run in isolated git worktrees
      → Merge-gate guard runs factory hooks
        → Launch agent drafts launch content (crewAI, es-419)
          → Marketing team reviews and publishes
```

Three always-on processes coordinate over Postgres and NATS:

| Process | Stack | Does |
|---|---|---|
| `console/` server | Nuxt 4 · Nitro · Bun | Web UI, API, auth (ZITADEL), webhooks |
| `console/workers/` | Bun | Queue, agent runs, routines, budgets, GitHub sync |
| `crews/` | FastAPI · crewAI | Spec, launch, marketing, SEO crews |

Two supporting pieces:

| Part | Stack | Does |
|---|---|---|
| `factory-cli/` | Rust | Merge-gate guard hooks, board/GitHub scripts |
| `skills/`, `hooks/`, `scripts/` | factory-board layout | Engineering lanes: build → QA → review → merge gate |

---

## Quick start (local dev)

```bash
# 1. Start infrastructure (postgres, nats, zitadel, crews, mailpit)
docker compose up -d

# 2. Copy and fill env
cp console/env.example console/.env
# ZITADEL_ISSUER and CLIENT_ID are pre-filled for dev
# Fill: SESSION_SECRET, RUN_TOKEN_SECRET (32-byte random hex)

# 3. Run migrations (first time)
cd console && bun run db:migrate

# 4. Start console (web + API) at http://localhost:3000
bun run dev

# 5. Start workers (separate terminal)
bun run workers:dev
```

Run the safety suite before every push:

```bash
bash tests/run-safety.sh
cd factory-cli && cargo test
```

Run console unit and integration tests:

```bash
cd console && bun test tests
```

---

## Documentation

| Doc | What it covers |
|---|---|
| [`docs/00-README.md`](docs/00-README.md) | Full index + phase status |
| [`docs/FACTORY-ADOPTION-GUIDE.md`](docs/FACTORY-ADOPTION-GUIDE.md) | **How to adopt factory in product repos** (devs & agents) |
| [`docs/01-BRD.md`](docs/01-BRD.md) | Business requirements `FBR-xx`, goals, decisions |
| [`docs/02-NFR.md`](docs/02-NFR.md) | Quality targets `FNFR-xx` and baselines |
| [`docs/03-DELIVERY-PLAN.md`](docs/03-DELIVERY-PLAN.md) | Architecture, ADRs `FADR-xx`, phases, risks, progress |
| [`docs/04-SOULTECH-CONTEXT.md`](docs/04-SOULTECH-CONTEXT.md) | Roles, products, non-negotiable rules |
| [`docs/06-ARCHITECTURE.md`](docs/06-ARCHITECTURE.md) | Stack, conventions, DB patterns, auth, NATS — practical reference |

---

## Upstream

Engineering lanes from [super-board v3.3.0](https://github.com/EricTechPro/super-board)
at commit [`d0b7d5a`](https://github.com/EricTechPro/super-board/tree/d0b7d5a), MIT license.
See [`LICENSE`](LICENSE).

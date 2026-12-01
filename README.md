# Werk030

> AI is the workforce. Architecture is the blueprint. Werk030 is the factory.

Werk030 is an open-source software factory for a small team that runs several products. People set
goals and approve; agents do the work. Business requests become specs, specs become tested pull
requests, and merged PRs become launch content. Every step has a budget, a human gate where it
matters, and an audit record.

## Status

Werk030 is early. It was one company's internal factory and is being made
company-neutral (`docs/RENAME-PLAN.md`).

**Works today:**
- The engineering lanes (build → QA → review → merge gate) driven by a GitHub Project board, with
  Rust guard hooks (`factory hook …`).
- `factory factory-adopt` installs the skills and hooks into a product repo;
  `factory update <repo>` refreshes an installed repo and migrates repos adopted under the old names.
- The console: ZITADEL login, orgs, members, approvals, inbox, budgets, routines, run records.
- The crews service: spec, launch, marketing and SEO crews behind HMAC-signed calls.

**Does not work yet** (details in [`docs/RENAME-PLAN.md` §8](docs/RENAME-PLAN.md)):
- The console run path is not end to end: the queue claim, admission and agent-run steps have
  known bugs, runs don't execute in a worktree of the target repo, and cost does not accrue.
- The audit log is append-only by convention only, not enforced by the database.
- Agent runs have no container or network isolation.
- OPA policies exist but are never evaluated.
- There is no CI.
- There is no production deploy; it runs locally with docker compose.

## How it works

```text
Approver files a business request
  → Spec crew drafts cards
  → Approver approves cards
    → Build / QA / Review agents run in git worktrees
      → Merge gate runs the guard hooks and checks proof
        → Launch crew drafts launch content in the org's locale
          → Marketing reviews and publishes (a human, never an agent)
```

Three processes share one Postgres database and one NATS server:

| Process | Stack | Does |
|---|---|---|
| `console/` server | Nuxt 4 · Nitro · Bun | Web UI (English), API, auth (ZITADEL), webhooks · `:3000` |
| `console/workers/` | Bun | Queue, agent runs, routines, budgets, GitHub sync |
| `crews/` | FastAPI · crewAI | Spec, launch, marketing, SEO crews · `:8001` |

Supporting parts:

| Part | Stack | Does |
|---|---|---|
| `factory-cli/` | Rust | The `factory` binary: guard hooks, board and GitHub scripts, adopt/update |
| `skills/`, `hooks/`, `scripts/`, `workflows/` | Claude Code skills, shell | Engineering lanes (`factory-board`, `factory-build`, `factory-qa`, `factory-review`, …) |

The console's name comes from `NUXT_PUBLIC_APP_NAME` (default `Werk030`). An org's `locale`
setting sets the language agents write content in (default `en`); the UI itself is English.

## Quick start (local dev)

Needs Docker, Bun, Rust (stable) and, for crews, `uv`.

```bash
# 1. Infrastructure: postgres, nats, zitadel, crews, mailpit (compose project "factory")
docker compose up -d

# 2. Env (first time). Fill SESSION_SECRET and RUN_TOKEN_SECRET (32-byte random hex).
#    Set the ZITADEL values for your local instance; see the comments in the file.
cp console/env.example console/.env

# 3. Migrations (first time)
cd console && bun install && bun run db:migrate

# 4. Console at http://localhost:3000
bun run dev

# 5. Workers (second terminal, in console/)
bun run workers:dev
```

Build the CLI with `cd factory-cli && cargo build --release`.

## Verify

```bash
bash tests/run-safety.sh                      # offline lane and hook suite
cd factory-cli && cargo test                  # factory CLI
cd console && bun test tests                  # console unit + integration (Docker for integration)
cd crews && uv run ruff check . && uv run pytest -m "not live"
```

## Documentation

| Doc | What it covers |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Operating manual: hard rules, change lanes, console/workers/crews rules |
| [`docs/00-README.md`](docs/00-README.md) | Full docs index and phase status |
| [`docs/01-BRD.md`](docs/01-BRD.md) | Business requirements `FBR-xx`, roles, goals, decisions |
| [`docs/02-NFR.md`](docs/02-NFR.md) | Quality targets `FNFR-xx` and baselines |
| [`docs/03-DELIVERY-PLAN.md`](docs/03-DELIVERY-PLAN.md) | Architecture, decisions `FADR-xx`, phases, progress |
| [`docs/06-ARCHITECTURE.md`](docs/06-ARCHITECTURE.md) | Practical reference: stack, DB, auth, NATS, testing |
| [`docs/09-FACTORY-ADOPTION.md`](docs/09-FACTORY-ADOPTION.md) | How to adopt Werk030 in a product repo |
| [`docs/10-WORKFLOW.md`](docs/10-WORKFLOW.md) | The full workflow end to end |
| [`docs/RENAME-PLAN.md`](docs/RENAME-PLAN.md) | The rename, and the known gaps (§8) |

## Upstream and license

The engineering lanes come from [super-board](https://github.com/EricTechPro/super-board) by
Eric Tech, at commit [`d0b7d5a`](https://github.com/EricTechPro/super-board/tree/d0b7d5a), under
the MIT license. Werk030 is MIT licensed too. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).

*Handwerk statt Hype.*

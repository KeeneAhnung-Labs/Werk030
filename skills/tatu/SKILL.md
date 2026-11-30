---
name: tatu
description: Repo profile for tatu — React + Vite (web/) + Fastify (api/) monorepo. Load before making any changes to this repo. Also load soultech-rules. If .planning/ exists, check STATE.md before starting work.
---

# tatu — repo profile

**Product:** Tatú — fan app + organizer dashboard for events. First event: Non Stop The Madness 2027. Separate company inside SoulTech — no shared code, DB or server with soultech-marketplace.

**Repo path:** `~/Consulting/SoulTech/tatu/`

**Structure:** monorepo — `web/` (React + Vite) and `api/` (Fastify + Node). Docs and AGENTS.md in Spanish.

**Trust ladder (28 Nov 2026):** Step 2 — factory-adopt done, CI confirmed, verify commands confirmed.

## Stack

| Layer | Tech | Key deps |
|---|---|---|
| Frontend | React 18 + Vite + TypeScript | react-router-dom, @testing-library/react, vitest |
| Backend | Fastify + Node + TypeScript | @fastify/cookie, @fastify/cors, qrcode, web-push |
| DB | Postgres (`db/schema.sql` — idempotent) | — |
| Deploy | Docker (`deploy/`) | — |
| CI | GitHub Actions | `guardas.yml` (main gate), `e2e.yml`, `nocturna.yml`, `publicar.yml`, `volver.yml` |

## Verify commands

```bash
# Frontend (run from web/)
npm run typecheck
npm run test

# Backend (run from api/)
npm run typecheck
npm run test
```

The CI gate is `.github/workflows/guardas.yml` — green means rules were followed.

## Before starting any work

```bash
python3 .guardas/bin/en-curso.py
```

Shows in-flight branches and what files they touch. If another branch touches what you're about to touch, merge it into yours or coordinate first.

## Conventions

- Code in English. User-visible text in **Spanish (es)** — not es-419, plain es.
- Market text (prices, currency, company name) from TenantConfig — never hardcoded.
- No shared code with soultech-marketplace. Each product is isolated.
- The factory opens PRs via GitHub App bot — never direct pushes.
- Read `docs/mapa-de-funciones.md` before touching any function.

## Lane classification defaults

| Path | Default lane |
|---|---|
| `web/src/` UI components, pages | Green |
| `api/src/` new endpoints, features | Yellow |
| `db/schema.sql`, auth, payments, secrets, `.github/workflows/` | Red |

## Branch / PR rules

- One main branch: `main`. Finished work merges via PR with CI green.
- Branch name: `issue-<N>-<slug>`, from main, in its own worktree.
- PR body: `Closes #N`.
- No `Co-Authored-By` trailer.
- Branch with no merge in one week → closed or archived.

## Factory status (28 Nov 2026)

- ✅ 17 factory skills linked in `tatu/.claude/skills/`
- ✅ Guard hooks active in `tatu/.claude/settings.json`
- ✅ Org `tatu` in factory DB — `http://localhost:3000/orgs/tatu`
- ⚠ GitHub App installation ID: get from CTO → `scripts/factory-org-bootstrap.sh tatu "Tatú" --installation-id <id>`
- ⚠ Super-board board: run `/super-board onboard` in tatu repo when ready
- ⚠ GSD planning: run `/gsd-onboard` in tatu repo to initialize `.planning/`

## GSD planning (when initialized)

If `.planning/` exists in tatu:
1. **Before any work:** `cat .planning/STATE.md` — shows current phase and what's in progress
2. **To sync plans to factory:** run `/gsd-bridge` from the factory repo against tatu
3. **To advance a phase:** run `/gsd-progress` after all tasks are shipped

GSD → Factory flow:
```
/gsd-plan-phase (in tatu)   → writes .planning/phases/NN-PLAN.md
/gsd-bridge ../tatu          → reads plan → creates factory spec cards
super-build / super-qa       → executes the cards
/gsd-ship (in tatu)          → creates the PR
```

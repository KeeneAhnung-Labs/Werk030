---
name: soultech-marketplace-web
description: Repo profile for soultech-marketplace-web — Nuxt 4, Nitro BFF, Bun, NATS. Load before making any changes to this repo. Stack, verify commands, and conventions.
---

# soultech-marketplace-web — repo profile

**Stack:** Nuxt 4, Nitro BFF, Bun; `workers/` process communicates over NATS.

## Verify commands

Run these before every push (exit non-zero = do not push):

```bash
bun run typecheck
bun run test
```

## Conventions

- BFF layer in `server/` (Nitro routes). No separate Fastify server.
- Workers in `workers/` — same repo, separate Bun process, NATS for IPC.
- All market text (currency, country, company name) from `TenantConfig`. Never hardcoded.
- Shared UI components: `St*` prefix (e.g. `StButton`, `StCard`).
- HMAC-sign every BFF→service call with `signedProxyHeaders(event)` (ADR-0017).
- No user JWT downstream. BFF issues its own service token.
- es-419 for all user-visible strings.
- eslint `^10.13.0` pinned — do not bump.

## Branch / PR rules

- Branch: `issue-<N>-<slug>` (e.g. `issue-42-add-invoice-export`)
- PR closes its issue: `Closes #N` in body.
- No `Co-Authored-By` trailer.
- One PR per issue.

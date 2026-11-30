# SoulTech context for the factory

What the factory has to know about SoulTech. The `soultech-rules` skill is written from this file.
If it disagrees with a product repo's own `AGENTS.md`/`CLAUDE.md`, the product repo wins: fix this file.

## Roles

People and agents are both members of the factory. Agents do and propose; people approve and are
accountable. The full agent-role catalog and the RACI are in `01-BRD.md` §4.

| Role | Kind | In the factory |
|---|---|---|
| CTO (technical lead) | Human | Owner and operator; integration owner; human merges; accountable for engineering agents |
| Engineer | Human | Picks and reviews cards; one engineer becomes second operator from Phase 4 |
| Commercial lead | Human | Files Business requests; approves spec cards; gives business acceptance; accountable for the spec agent |
| Marketing team | Human | Files Marketing requests; reviews and publishes launch drafts; accountable for launch and marketing agents |
| CEO | Human | Sponsor; budgets; `needs:ceo` decisions |
| Orchestrator | Agent | Plans waves, claims cards, dispatches lanes |
| Spec agent | Agent | Request → proposed cards |
| Builder · Tester · Reviewer | Agent | The super-board lanes: build, QA, review and merge gate |
| Launch agent · Summary agent · Marketing agent | Agent | Launch drafts, Friday summary, content and SEO drafts |

Agents never publish, approve in a human's place, or act outside tasks, comments, PRs and approvals.

## Factory architecture

Three always-on processes talk over Postgres and NATS. Agent runs spawn on demand.

```
Browser (es-419)
  ↕ HTTPS
console/server/api/   Nuxt 4 + Nitro BFF  — API routes, auth (ZITADEL), webhooks   :3000
  ↕ Drizzle/Postgres               ↕ NATS
console/workers/      Bun process         — queue, runs, routines, budgets, metrics
crews/                FastAPI + crewAI    — spec, launch, marketing, SEO crews       :8001
  ↕ Anthropic API
Agent runs            Claude Code adapter — code work, isolated git worktrees
stf                   Rust binary         — merge-gate guard hooks, board scripts
```

**Sources of truth** — one home per fact (FRN-01):
- **GitHub**: code, dev cards, PRs, branch state
- **Postgres**: orgs, agents, approvals, budgets, routines, runs, audit log

**Service calls** — the BFF never passes a user JWT downstream. All service-to-service calls are HMAC-signed (ADR-0017, FNFR-34). GitHub agents act as the factory's GitHub App bot, never as a person (FNFR-39).

## Planned orgs

The factory is multi-tenant from day one. Each org is an isolated tenant with its own agents, budgets, approvals and audit log. GitHub repos are linked per org.

### Org 1 — SoulTech Marketplace (Phase 2, active)

| Repo | Stack | Verify commands |
|---|---|---|
| `soultech-marketplace-web` | Nuxt 4, Nitro BFF, Bun; workers; NATS | `bun run typecheck`, `bun run test` |
| `soultech-marketplace-agents` | FastAPI, Python, uv; crewAI | `uv run ruff check .`, `uv run pytest -m "not integration and not live"` |

Skills already written: `skills/soultech-marketplace-web/SKILL.md`, `skills/soultech-marketplace-agents/SKILL.md`.

### Org 2 — Tatú (Phase 4, confirmed — D6 resolved 27 Nov 2026)

| Repo | Stack | Verify commands |
|---|---|---|
| `tatu` | React + Vite, Fastify → Nitro migration pending | `bun run typecheck`, `bun run test` (confirm with CTO before onboarding) |

Tatú is a separate product: no shared code, database or server with the marketplace. Its docs are in Spanish.

**D6 decision (27 Nov 2026):** Tatú is confirmed as the second org. It goes live in Phase 4 (target: 22 Mar 2027), ahead of BuyBolivia.

**Important**: the factory **never commits to `tatu` directly** from this repo. Agents open PRs in the `tatu` worktree through the GitHub App bot — the same as any other org.

Pre-work for Tatú (Phase 4.0, unblocked):
1. ✅ Create `skills/tatu/SKILL.md` profile
2. ✅ Trust ladder assessment: Tatú is at step 1 (agents know the repo via skill profile; CI is next)
3. Add repo link in the console (`POST /api/orgs` + `POST /api/orgs/:slug/repos`)
4. Hire agents (spec-agent + build-agent minimum)
5. Verify by running one spec task end-to-end

### Org onboarding checklist

For any new org/repo:
- [ ] Create org in the console (`POST /api/orgs`)
- [ ] Add `repo_links` row: repo name, default branch, verify commands, GitHub installation ID
- [ ] Write a skill profile at `skills/<repo>/SKILL.md`
- [ ] Hire agents (spec-agent, build-agent minimum)
- [ ] Set org budget
- [ ] Add the Friday-summary routine
- [ ] Verify by running one spec task end-to-end

### Reference repos (read-only, never commit)

| Repo | Why we look but don't touch |
|---|---|
| `discover-stc-backend`, `discover-stc-frontend` | Reference patterns; CI is different |

## VPS infrastructure (Phase 3.2 — deferred, waiting for CTO)

Target: **Hetzner CAX21** — 4 vCPU, 8 GB RAM, arm64. Orchestrated by **Minga**.

| Component | What runs |
|---|---|
| Docker Compose | console + workers + crews + Postgres + NATS |
| Traefik | Reverse proxy, TLS termination |
| ZITADEL | OIDC provider (self-hosted or zitadel.cloud) |
| Infisical | Secrets (ANTHROPIC_API_KEY, GitHub App PEM, session secret…) |
| Backup cron | Daily `pg_dump` → S3-compatible off-machine, 14-day retention (FNFR-23) |

Deploying or changing the VPS is a human action — the factory never deploys itself. The CTO confirms each deploy.

## Non-negotiable rules (marketplace repos)

1. Code in English. UI copy in Spanish, Latin America (es-419).
2. No market text in code: no "Bolivia", "Bs", "tú". All market text comes from `TenantConfig`.
3. Never pass the user JWT downstream. The BFF uses its own service token.
4. Every GET route returns `{ _degraded: true }` on a 5xx. Never `null`.
5. Every BFF call to downstream services is HMAC-signed with `signedProxyHeaders(event)` (ADR-0017).
6. Shared UI components use the `St*` prefix.
7. eslint stays pinned at `^10.13.0`, because 10.14.0 has a findUp regression.
8. No `Co-Authored-By` trailer on any commit.
9. Run the repo's verify commands before every push.
10. At most 1–2 Opus agents at a time. 3 or more hit 429 rate limits.

## Process

From `~/Consulting/SoulTech/docs/04-launch-plan/10-github-projects-v2-proposal.md`:

- Everything starts as a ticket, including commercial ideas. Decisions are written in the ticket,
  not in WhatsApp or DMs.
- Max 2 cards in progress per person.
- PRs close their issue with `Closes #N`. A human approves within 48 hours.
- Friday summary with screenshots, read by the CTO and the commercial lead.
- Stable IDs from the product docs: `BR-xx`, `NFR-xx`, `UC-xx`, `RN-xx`, `ADR-xxxx`. Tickets and PRs cite
  them. The factory's own IDs are `FBR-xx`, `FNFR-xx`, `FRN-xx`, `FADR-xx`.
- GitHub org `soultech-OS` is on the Free plan, so there are no environment-scoped secrets and no
  branch protection.

## Writing

- Commits are short: what changed and why.
- **Console UI** (operator-facing): English. The console is used by the CTO, engineers and the commercial lead who all work in English.
- **Agent outputs for end-users**: es-419. Launch drafts, marketing content, approval messages, and Friday summaries that the commercial lead or marketing team reads are in Latin American Spanish.
- **Product user-facing copy** (marketplace, tatu): es-419, via `TenantConfig`. Never hardcoded in source.

## Phrases the CTO uses

- "work on next wave": scout, pick the highest-impact item, implement, open a PR, move on.
- "merge all": check CI, fix flakes, merge the green PRs. Valid for that turn only.
- "state here?": a short status table, no recap.

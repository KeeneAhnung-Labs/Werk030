---
id: 2026-11-28-workflow
title: "SoulTech Factory — Full workflow guide"
created: 2026-11-28
audience: [CTO, Engineers, Agents]
---

# SoulTech Factory — Full workflow guide

How the factory works end-to-end: from business idea to shipped code, with or without the console UI.

---

## The two-layer model

```
┌─────────────────────────────────────────────────────────────┐
│  PLANNING  (GSD)                                            │
│  .planning/ committed to repo                               │
│  /gsd-plan-phase → PLAN.md → decisions, goals, REQ-xx IDs  │
└──────────────────────────────┬──────────────────────────────┘
                               │  /gsd-bridge
                               ▼
┌─────────────────────────────────────────────────────────────┐
│  EXECUTION  (Factory)                                       │
│  /factory-spec → dev cards → factory-build → QA → merge     │
│  crews/ → spec, launch, marketing content                   │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│  GITHUB                                                     │
│  Issues (Backlog → Build → QA → Review → Done)             │
│  PRs opened by factory bot, merged by merge gate            │
└─────────────────────────────────────────────────────────────┘
```

**GSD handles the WHAT.** Architecture decisions, phase goals, numbered requirements, tradeoff analysis — all stored in `.planning/` and committed to git.

**Factory handles the HOW.** Agent runs, spec cards, build agents, QA, review, launch copy — driven by GitHub issues and the factory-board pipeline.

---

## Onboarding a new product repo

### Step 1 — Install the factory pipeline

From the factory repo:

```bash
/factory-adopt ../acme-web
```

The `/factory-adopt` wizard (7 steps):

| Step | What happens |
|---|---|
| 1 🔍 Checks | Verifies factory, postgres, gh — blocks if anything is missing |
| 2 🔧 Factory board | Sets up the delivery board (or runs `/factory-board onboard`) |
| 3 🔗 Skills | Symlinks 17 factory skills into `.claude/skills/` |
| 4 🏷️ Labels | Creates 8 factory labels on GitHub (lane:green/yellow/red, lane:spec, factory:approved, etc.) |
| 5 📜 AGENTS.md | Adds factory rules block (lane classification, skill-loading) |
| 6 🏢 Org | Creates the org in the factory DB |
| 7 ✅ Review | Full checklist + pending items |

**What you get after adoption:**

```
/factory-spec        business spec wizard → dev cards
/factory-launch      launch copy after a card is shipped
/factory-copy-review reviews UI copy in es-419
/factory-rules       factory non-negotiable rules
/factory-build          builds a card in its own worktree
/factory-qa             tests a PR
/factory-review         reviews + merge gate
/factory-collect        finds bugs from logs/PRs/architecture
/factory-approve      approves spec cards without opening the console
/gsd-bridge           syncs GSD plans to factory cards
```

### Step 2 — Set up GSD planning (optional but recommended)

In the product repo:

```bash
/gsd-onboard     # brownfield: maps existing codebase
# or
/gsd-new-project # greenfield: starts from scratch
```

GSD creates `.planning/` with:
- `PROJECT.md` — product identity
- `ROADMAP.md` — milestones and phases
- `REQUIREMENTS.md` — numbered acceptance criteria (REQ-xx)
- `STATE.md` — current position (phase, status)
- `phases/NN-PP-PLAN.md` — executable plan per phase

---

## The standard development cycle

### For a business request (from the commercial lead)

```
1. Commercial lead opens /orgs/acme/requests/new-business in the console
   OR: /factory-spec in a Claude Code session

2. Spec crew generates proposed dev cards
   (problem / context / fix / AC / risk per card)

3. Human reviews and approves via:
   - Console: /orgs/acme/approvals/[id]
   - Headless: /factory-approve acme

4. Approved cards land in GitHub Backlog with lane:spec label

5. factory-board picks them up:
   /factory-build  → builds in isolated worktree → opens draft PR
   /factory-qa     → tests the PR
   /factory-review → reviews + merge gate

6. After merge:
   /factory-launch → generates launch copy (release note, LinkedIn, WhatsApp)
```

### For a GSD-planned phase

```
1. In the product repo:
   /gsd-discuss-phase   → capture decisions
   /gsd-plan-phase      → research + decompose → writes PLAN.md

2. In the factory repo:
   /gsd-bridge ../acme-web  → reads PLAN.md → proposes factory spec cards
                          → files cards as GitHub issues (lane:spec)

3. Factory executes:
   factory-board board drains: Build → QA → Review → Done

4. After all cards shipped:
   In product repo: /gsd-ship → creates PR with plan-generated body
   In factory repo: /gsd-bridge marks tasks done in PLAN.md

5. /gsd-progress → advances STATE.md to next phase
```

---

## Running without the console UI

Everything in the factory pipeline works headless — no browser needed.

### Bootstrap a new org

```bash
# From factory repo:
bash scripts/factory-org-bootstrap.sh acme "Acme" \
  --repo-url "https://github.com/<owner>/acme-web"
```

### Trigger a crew run

```bash
bash scripts/factory-run-trigger.sh acme spec \
  --repo-url "https://github.com/<owner>/acme-web"
```

Crew types: `spec` | `launch` | `marketing-content` | `marketing-seo`

### Approve a spec without the console

```bash
# List pending approvals
bash scripts/factory-approval-list.sh acme

# Decide
bash scripts/factory-approval-decide.sh <approval-id> approved
# or
bash scripts/factory-approval-decide.sh <approval-id> sent-back --reason "Need more context on the edge case"
```

Or use the interactive wizard:
```bash
/factory-approve acme
```

---

## The console UI (for visibility and management)

Start the full dev stack:

```bash
# From factory repo (OrbStack must be running first)
docker compose up -d
cd console && bun run dev
```

Open http://localhost:3000 — login with `zitadel-admin@zitadel.localhost` / `RootPassword1!`

**After fresh ZITADEL init**, apply two SQL patches (see `console/env.example` for full commands):
```sql
-- 1. Disable v2 login UI (not in v4.20.6)
UPDATE projections.instance_features5 SET value='{"required":false}' WHERE key='login_v2';
-- 2. Register Factory Console app
-- (see console/env.example for full INSERT statements)
```

### Console pages

| Page | What it shows |
|---|---|
| `/orgs` | All orgs, create new |
| `/orgs/[slug]` | Dashboard: 5 metric cards, 7-day activity chart, recent runs, pending approvals |
| `/orgs/[slug]/agents` | Hired agents, pause/resume, metrics |
| `/orgs/[slug]/runs` | Live and historical runs (WebSocket updates) |
| `/orgs/[slug]/approvals` | Approval queue — approve/reject spec cards |
| `/orgs/[slug]/budgets` | Budget controls and spend tracking |
| `/orgs/[slug]/repos` | Linked repos and GitHub App status |
| `/orgs/[slug]/routines` | Scheduled agent routines |
| `/orgs/[slug]/cards` | GitHub card mirror (issues/PRs by org) |
| `/orgs/[slug]/lessons` | Lessons register — record learnings from runs |
| `/orgs/[slug]/settings` | Brand voice, locale, timezone |
| `/me/inbox` | Approvals assigned to you |
| `/orgs/[slug]/requests/new-business` | Submit a business request |
| `/orgs/[slug]/requests/new-marketing` | Submit a marketing request |

---

## Guard hooks (active on adopted repos)

After `/factory-adopt`, every Claude Code session in the product repo has these pre-tool guards:

| Hook | Blocks |
|---|---|
| `guard-secrets` | Credentials, API keys in Bash/Read/Grep args |
| `guard-key-literals` | Hardcoded key patterns in edits |
| `guard-worktree-path` | Agents escaping their worktree |
| `guard-delete-outside` | Deletion outside current working dir |
| `guard-protected-push` | Force-push to main |

---

## Change lanes

Every PR must include `Lane: green/yellow/red` in the description.

| Lane | What belongs here | Review |
|---|---|---|
| 🟢 Green | Screens, text, copy fixes, tests | CI green → merge |
| 🟡 Yellow | New features, no money/personal data | Staging → 48h review |
| 🔴 Red | DB schema, auth, money, secrets, infra | Review **before** production |

---

## Skills quick reference

### For agents working in a product repo

Load these at the start of every session:

```bash
/factory-rules   # non-negotiable factory rules
/<repo-profile>   # the adopted repo's profile skill
```

### For planning work

```bash
/gsd-onboard              # initialize .planning/ in a repo
/gsd-plan-phase           # research + decompose a phase
/gsd-discuss-phase        # capture decisions before planning
/gsd-progress             # check and advance current state
```

### For factory operations (from factory repo)

```bash
/factory-adopt ../acme-web    # onboard a product repo
/gsd-bridge ../acme-web       # sync GSD plans → factory cards
/factory-approve acme     # approve pending spec cards (headless)
/factory-collect            # find bugs → file tickets
```

### For development work (in product repo)

```bash
/factory-build   # take a card, implement it
/factory-qa      # test a PR
/factory-review  # review + merge gate
/factory-spec # spec a business request
/factory-launch # write launch copy after a merge
```

---

## factory CLI quick reference

```bash
factory factory-adopt <repo>              # symlink skills + merge guard hooks
factory approval list <org-slug>          # list pending approvals
factory approval decide <id> approved     # decide an approval
factory hook guard-secrets                # guard hook (called by Claude Code)
factory agents-md …                       # manage AGENTS.md
factory settings hooks …                  # merge settings snippets
```

---

## Infrastructure (Phase 4.1 — when Minga is ready)

Pre-staged in `docker/prod/compose.yml`:
- Hetzner CAX21 (ARM64), Traefik TLS, Let's Encrypt
- Daily `pg_dump` → S3, 14-day retention (`scripts/backup-postgres.sh`)
- Deploy runbook: `docs/runbook/deploy.md`

Blocked on: Minga VPS access + AWS Bedrock `eu-central-1` access.

---

## Open decisions (need CTO)

| Item | Unlocks |
|---|---|
| Minga VPS access | Phase 4.1 — VPS deploy, production stack |
| AWS Bedrock `eu-central-1` | LLM migration from direct Anthropic (ADR-0004) |
| Gate G1 (Paperclip pilot, D2, D5) | Phase 4.2 — second-org onboarding |
| GitHub App installation ID per adopted repo | Auto-PR by factory bot |

---
id: 2026-11-28-workflow
title: "Werk030 — Full workflow guide"
created: 2026-11-28
audience: [CTO, Engineers, Agents]
---

# Werk030 — Full workflow guide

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
│  Issues (Backlog → Ready → Build → QA → Review → Done)     │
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
/factory-copy-review reviews UI copy against the org locale and brand voice
/factory-rules       factory non-negotiable rules
/factory-build          builds a card in its own worktree
/factory-qa             tests a PR
/factory-review         reviews + merge gate
/factory-collect        finds bugs from logs/PRs/architecture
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

3. Each card is an issue in Backlog with the lane:spec label, under its request.
   Human reviews and approves via:
   - Console: /orgs/acme/approvals/[id]
     (the headless command refuses proposed cards: it cannot update GitHub)

4. In the console, an approved card gets the `ready` label and can be started there;
   a rejected one is closed and the request says why.

5. Approver moves the cards to start from Backlog → Ready, top card first.
   A run never takes Backlog cards: moving a card to Ready is the go signal.
   A label on the issue does nothing on its own.

6. factory-board picks up Ready cards, one Builder at a time:
   /factory-build  → builds in isolated worktree → opens draft PR
   /factory-qa     → tests the PR
   /factory-review → reviews + merge gate

   A card labelled `needs:acceptance` also goes to its approver: when every criterion in the PR is
   proved, or the PR is marked ready, the console asks them to accept it or send it back
   (/orgs/acme/tasks/[id]/acceptance). The answer is written on the PR.
   A line `Preview: https://…` in the PR text becomes the preview link.

7. After merge:
   /factory-launch → generates launch copy (release note, changelog, LinkedIn post, customer message) in the org's locale
   In the console: merging a PR labelled `release:customer-facing` starts the launch agent, and marketing
   reviews the four drafts in the inbox. Copy them from there: nothing is published for you.
```

### For a GSD-planned phase

```
1. In the product repo:
   /gsd-discuss-phase   → capture decisions
   /gsd-plan-phase      → research + decompose → writes PLAN.md

2. In the factory repo:
   /gsd-bridge ../acme-web  → reads PLAN.md → proposes factory spec cards
                          → files cards as GitHub issues (lane:spec)

3. Approver moves the cards to start from Backlog → Ready, then
   factory-board drains: Ready → Build → QA → Review → Done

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

### Decide an approval without the console

Not for cards the spec agent proposed, an agent's question, or a delivery to accept. Those are decided in the
console, which updates GitHub and sends the answer to the agent.

```bash
# List pending approvals
factory factory-approval list acme

# Decide
factory factory-approval decide <approval-id> approved
# or
factory factory-approval decide <approval-id> sent-back --reason "Need more context on the edge case"
```

---

## The console UI (for visibility and management)

Start the full dev stack:

```bash
# From factory repo (a Docker runtime must be running)
docker compose up -d
cd console && bun run dev
```

Open http://localhost:3000 and sign in with the dev ZITADEL admin (see `console/env.example`).

**After a fresh ZITADEL init**, follow the steps in `console/env.example`: disable the v2 login UI
if the login page fails, and create the console PKCE app to get your `ZITADEL_CLIENT_ID`.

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
| `/orgs/[slug]/summary` | The last Friday summary: shipped, blocked, spend against budget |
| `/orgs/[slug]/lessons` | Lessons register — record learnings from runs |
| `/orgs/[slug]/settings` | Brand voice, locale, timezone |
| `/me/inbox` | Approvals assigned to you |
| `/orgs/[slug]/requests/new-business` | Submit a business request |
| `/orgs/[slug]/requests/new-marketing` | Submit a marketing request |
| `/orgs/[slug]/tasks/[id]/acceptance` | Accept a delivery or send it back |

Step by step: [`runbook/using-werk030.md`](runbook/using-werk030.md). Diagrams: [`11-HOW-IT-WORKS.md`](11-HOW-IT-WORKS.md).

---

## Guard hooks (active on adopted repos)

After `/factory-adopt`, every Claude Code session in the product repo has these pre-tool guards:

| Hook | Blocks |
|---|---|
| `guard-secrets` | Credentials, API keys in Bash/Read/Grep args |
| `guard-key-literals` | Hardcoded key patterns in edits |
| `guard-worktree-path` | Agents escaping their worktree |
| `guard-delete-outside` | Deletion outside current working dir |
| `guard-outward` | An agent merging, approving, releasing, publishing or writing the approving `done` |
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
factory factory-approval list acme   # pending approvals (headless)
/factory-collect            # find bugs → file tickets
```

### Multi-agent workflows (any repo with the pack installed)

Run these with the Workflow tool, by name, when you want many agents on one question. Each
fans out, then checks its own results. They report only; `/factory-collect` files tickets.

| Workflow | Ask | Args | Returns |
|---|---|---|---|
| `bug-finder` | "use a workflow to find bugs in console/server" | `{ path }` | Findings from 4 scans (security, performance, logic, quality); every critical or high one survived a skeptic |
| `test-generator` | "use a workflow to generate tests for console/server/utils" | `{ path, max? }` (default 10 modules) | One new, run test file per untested module, each reviewed |
| `impact-analyzer` | "use a workflow to analyze the impact of changing console/server/middleware/org.ts" | `{ file, change? }` | Dependents, then API, data, security and testing impact with an overall risk |

`factory-wave` (board waves) and `ui-refine-loop` are started by their skills, not by hand.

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
factory factory-approval list <org-slug>  # list pending approvals
factory factory-approval decide <id> approved  # decide an approval
factory hook guard-secrets                # guard hook (called by Claude Code)
factory agents-md …                       # manage AGENTS.md
factory settings hooks …                  # merge settings snippets
```

---

## Infrastructure

`docker-compose.prod.yml` and `docker-compose.staging.yml` run the pre-built images. ZITADEL runs
as a separate service in those setups. There is no production deploy runbook yet: choosing a
hosting target, TLS and backups is up to each operator.

---

## Open items

| Item | Unlocks |
|---|---|
| GitHub App installation ID per adopted repo | Auto-PR by the factory bot |
| A hosting target for the stack | Running the console and crews outside a laptop |
| The known gaps in `docs/RENAME-PLAN.md` §8 | A first run against real GitHub, isolation for the lanes |

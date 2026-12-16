---
id: 2026-11-25-werk030-delivery-plan
type: plan
title: "Werk030 — Architecture and delivery plan"
created: 2026-11-25
updated: 2026-12-16
version: "0.2 — company-neutral"
project: "Werk030"
audience: [Owner, Engineers]
tags: [werk030, architecture, plan, roadmap, adr]
status: draft — pending the owner's review
---

# Werk030 — Architecture and delivery plan

> Implements `01-BRD.md` under the targets in `02-NFR.md`. Phases have exit criteria and a progress
> list. A box is ticked only when its check passes, with the commit SHA next to it. Phases 0–3 and
> the §8 boxes are history: they record how Werk030 was first built, with the original plan's dates.

## 1 · Summary

Build the factory from three things a team can reuse, plus one thing it builds:

1. **Engineering lanes**: super-board v3.3.0 (MIT), with its bash/Python glue ported to one Rust
   binary (`factory`), adopter rules added and lanes run lean.
2. **Imported runtime**: Paperclip's Claude Code adapter (`@paperclipai/adapter-claude-local`,
   MIT, on npm) to start and account for agent runs. Install it as a package; don't copy it.
3. **Ported designs**: Paperclip's ideas for orgs, wake queue with atomic checkout, budgets,
   routines and approvals, rewritten small for the factory's stack. Its code is too coupled to copy:
   `budgets.ts` alone imports ~20 modules.
4. **Built here**: a Nuxt 4 console (Nitro BFF + a workers process, no Fastify) with its own
   English UI, and crewAI crews for Business and Marketing work.

## 2 · Options considered

| Option | What it is | Verdict |
|---|---|---|
| A · Paperclip as is | Run Paperclip and load the factory skills into it | **Runner-up.** Covers most MVP needs out of the box. But: React UI you don't own, ~18k files you can't maintain, Express + its own tracker, weaker merge gates, fast churn |
| B · Full rewrite | Rewrite factory-board and Paperclip in the factory's stack | Rejected. Months of work rebuilding features the team doesn't need (13 adapters, plugins, chat, voice) |
| C · **Hybrid import** | Keep factory-board lanes (+ Rust `factory`); import Paperclip's adapter package; port its core designs; own Nuxt UI; crewAI for non-code | **Recommended** |

**What would flip it to A:** a one-week Paperclip pilot (Phase 1) shows it covers ≥ 80% of the MVP
`FBR`s, its UI is acceptable to the approver, and its idle footprint fits FNFR-03/04. Then
the team adopts Paperclip, keeps the factory skills and `factory`, and skips Phase 2.

**Decided 16 Dec 2026 (Gate G1, owner): C.** The console is built directly. No pilot was run, so the
condition above was not evaluated (`phase1-results.md`).

### Trade-offs

| Criterion | A · Paperclip | B · Rewrite | C · Hybrid |
|---|---|---|---|
| Time to first daily use by the approver | ~1 week | 4–6 months | ~10 weeks (end of Phase 2) |
| Fit with the team's stack and rules | Low (React, Express, own tracker) | High | High |
| Code the team must maintain | None, but no control | All of it | Small: console + crews + `factory` |
| Merge-gate strength (FBR-21/22) | Medium | High | High (factory-board's gate) |
| Upstream churn risk | High | None | Low (one pinned package) |
| RAM (FNFR-01–09) | Server + Postgres, unmeasured | Lowest possible | Close to B |

## 3 · Architecture

### 3.1 Style and boundaries

A **modular monolith** in one repo, deployed as three processes plus the agent runs: a Nuxt app plus a `workers/` process, talking over NATS.

| Part | Stack | Owns |
|---|---|---|
| `console/` web | Nuxt 4, Nitro (BFF), Bun | UI (English, `Factory*` components), API routes, auth sessions |
| `console/workers/` | Same codebase, own process | Wake queue and checkout, run dispatch through the adapter, routine scheduler, budget enforcer, GitHub poller |
| `crews/` | Python, FastAPI, crewAI | Spec crew, launch crew, marketing routines; woken over NATS, HMAC-signed calls |
| `factory-cli/` | Rust | Guard hooks and board/GitHub scripts used by the lanes |
| Root (`skills/`, `workflows/`, `scripts/`, `hooks/`, `tests/`) | factory-board layout | Engineering lanes: build, QA, review, merge gate |

**Console modules.** Each module owns its tables, and other modules call its service, never its tables (FNFR-71):

| Module | Owns | BRD |
|---|---|---|
| identity | **principals** (one table for people and agents, `kind = human \| agent`), memberships, roles, sessions (ZITADEL for people, run tokens for agents) | FBR-05, FBR-45 |
| orgs | orgs, market settings, repo profiles, templates | FBR-01–04 |
| work | requests, task mirror of GitHub cards, assignments to any principal, typed handoffs | FBR-10–15, FBR-24, FBR-46, FBR-48 |
| approvals | approval items and decisions | FBR-13, FBR-22, FBR-30, FBR-51 |
| agents | agent-role catalog (BRD §4.2), agent profiles (runtime, model, skills, accountable role), versioned config, performance metrics | FBR-40, FBR-47, FBR-49, FBR-54 |
| runs | wake queue, checkout, run records, transcripts, cost | FBR-43, FBR-50 |
| routines | schedules and webhook triggers | FBR-41, FBR-42 |
| budgets | policies, spend ledger, stops | FBR-51 |
| activity | append-only audit log | FBR-52 |
| github | GitHub App, webhooks, sync, issue creation | FBR-02, FBR-24 |
| notify | email now, push later; Slack team channel (outbound) | FBR-60, FBR-63 |

**Tables each module owns** (FNFR-71; the names are the Drizzle exports in `console/server/db/schema.ts`,
and `console/tests/architecture/modules.ts` holds the same map). Proposed in GSD Phase 2: the owner
confirms it in the pull request.

| Module | Tables |
|---|---|
| identity | principals, memberships |
| orgs | orgs, repoLinks |
| work | cards, tasks, agentThreads, agentMessages, agentMessageReceipts |
| approvals | approvalRequests |
| agents | agents, agentMetrics, lessons |
| runs | runs, runScores |
| routines | routines |
| budgets | budgets, budgetSpend, dailySpend |
| activity | activity |
| notify | notifications, slackThreads |
| github | none of its own; it changes cards through work |

`console/tests/architecture.test.ts` enforces this as a ratchet: a write to another module's table
fails unless it is in the committed allowlist, and the allowlist may only shrink as modules gain
services. Cross-module reads are reported, not failed.

**Agents are principals, not plumbing.** People and agents share one principal model, so every
module treats them the same way. A task's assignee, a comment's author, an audit entry's actor and an
approval's requester can each be either kind. Only authority differs:
- An approval that policy reserves for a human checks `kind = human` (FRN-08).
- Each agent row points to its accountable human role (FRN-07).
- An agent's permissions come from its agent role. A run can drop permissions but never add them (FNFR-95).

On GitHub, agents act through the factory's GitHub App bot identity, and the agent and run are named in
each commit trailer and comment (FNFR-39).

### 3.2 Sources of truth (FRN-01)

| Fact | Lives in | Others hold |
|---|---|---|
| Code, branches, PRs, dev cards and their status | GitHub (Issues + Project) | Console: read-only mirror |
| Orgs, members, agents, approvals, budgets, routines, runs, Business/Marketing tasks, audit log | Console Postgres | — |
| Secrets | Infisical | Nothing at rest |
| Identities | ZITADEL | Console: member id + role |

### 3.3 System context

```mermaid
flowchart LR
  subgraph People
    OWN[Owner and engineers]
    BIZ[Approver]
    MKT[Marketing]
    SPN[Sponsor]
  end
  subgraph Factory["Werk030"]
    WEB["console web<br/>Nuxt 4 + Nitro BFF"]
    WRK["console workers<br/>queue · routines · budgets · sync"]
    CRW["crews<br/>crewAI + FastAPI"]
    LANES["engineering lanes<br/>factory-board + factory"]
    PG[(Postgres)]
  end
  GH[GitHub: repos, issues, Project, PRs]
  ZT[ZITADEL]
  INF[Infisical]
  NATS{{NATS}}
  LLM[Model provider]

  BIZ & MKT & SPN & OWN --> WEB
  WEB --> ZT
  WEB --> PG
  WRK --> PG
  WEB -. nudge .-> NATS -. wake .-> WRK
  WRK -- "HMAC, service token" --> CRW
  WRK -- "Claude Code runs (Paperclip adapter)" --> LANES
  LANES --> GH
  WRK -- "GitHub App: sync, create issues" --> GH
  GH -- webhooks --> WEB
  WRK & CRW --> INF
  LANES & CRW --> LLM
```

### 3.4 Main flow: business request → launch

```mermaid
sequenceDiagram
  participant M as Approver (console)
  participant C as Console
  participant W as Workers
  participant S as Spec crew
  participant G as GitHub
  participant L as Lanes (build/QA/review)
  participant K as Launch crew
  participant D as Marketing (console)

  M->>C: Business request
  C->>W: task created (queue)
  W->>S: run spec (HMAC)
  S-->>W: proposed cards (schema-checked)
  W->>G: create issues in Backlog, linked as sub-issues
  C->>M: Needs you: approve cards
  M->>C: approve
  C->>G: move to Ready
  G->>L: wave picks the cards
  L->>G: PR + proof; merge gate exit 7 for dept:business
  C->>M: acceptance with screenshots
  M->>C: accept
  C->>G: human merge by owner, or merge per policy
  G-->>W: merged + release:customer-facing
  W->>K: run launch (HMAC)
  K-->>C: drafts (release note, changelog, social post, customer message)
  C->>D: review and publish (a human publishes)
```

### 3.5 Runs, queue and checkout (ported design)

- **Queue in Postgres.** Wake rows are claimed with `SELECT … FOR UPDATE SKIP LOCKED`. A per-agent
  Postgres advisory lock means one run per agent at a time. Repeated wake
  requests for the same agent and task are merged into one. NATS only **nudges** workers so they
  wake up fast, and a 30 s poll covers a lost message (FNFR-11, FNFR-21).
- **Admission.** A run starts only if the caps allow it (FNFR-08), the budget has room (FNFR-51) and
  the agent isn't paused (FBR-44).
- **Execution.** Code work runs through `@paperclipai/adapter-claude-local`: `execute(ctx)`, with the
  console supplying `ctx` (usage, progress and observability callbacks). Paperclip's callback API
  (`PAPERCLIP_API_URL`/`KEY`) is not used. Non-code work goes to crews over NATS + HMAC.
- **Ending.** Every run writes tokens, cost, exit state and transcript link. The agent process exits
  (FNFR-06).
- **Fallback if the adapter spike fails:** start `claude -p` directly from the workers. factory-board's
  legacy runner shows the flags. That loses the adapter's stream parsing and cost accounting,
  which have to be rewritten.

## 4 · Decisions (FADR)

Each becomes an ADR file once accepted.

| ID | Decision | Why | Flip if |
|---|---|---|---|
| FADR-01 | Hybrid import (option C) *(confirmed 16 Dec 2026 at Gate G1, without a pilot)* | Fit with the stack and rules, small surface to maintain, keeps the strong merge gate | Pilot result in §2 |
| FADR-02 | One Nuxt/Nitro app + a workers process; no Fastify | A proven Nuxt + workers pattern; no HMAC hop inside; one process to secure | A module needs separate scaling or its own team |
| FADR-03 | Postgres is the queue; NATS only nudges | State already lives in Postgres; one durable system, not two | > 50 runs/min, or multi-region |
| FADR-04 | GitHub is the source of truth for dev cards; the console mirrors them through a GitHub App | factory-board, lanes and merge gate depend on it; no double entry | GitHub limits block a needed feature |
| FADR-05 | Claude Code for code work; crewAI for non-code crews; the same skill text is the instruction source for both | No coding harness (300–800 MB) for writing specs and posts | crewAI evals < 90% (FNFR-92) or no RAM/cost gain: run those as Claude Code lanes, whose skills already work |
| FADR-06 | ZITADEL OIDC for people; GitHub App installation tokens for agents | Self-hostable, standard OIDC; short-lived, repo-scoped tokens (FNFR-33) | — |
| FADR-07 | Rust only for `factory` (hooks, scripts) | That's where the per-call overhead is (FNFR-01); the console stays in the team's TS stack | — |
| FADR-08 | DB access layer: Drizzle ORM on the postgres-js driver, migrations with drizzle-kit *(revised 30 Nov 2026: was "the same as one product repo")* | Type-safe SQL and generated migrations, without a heavy client | Drizzle blocks a needed query or migration pattern |
| FADR-09 | *(accepted 6 Dec 2026, D7)* Agent messages go through the console over HTTPS: recorded as activity and on the issue, recipients woken by a NATS nudge; no agent endpoints on people's machines, no A2A between our own agents. Design and implementation status (partly built): [`adr/FADR-09-agent-messaging.md`](adr/FADR-09-agent-messaging.md) | Keeps the audit log, role checks and "content is data" in one place; no new technology | An agent outside the factory must talk to ours (add one A2A gateway in the console), or > 50 messages/min |
| FADR-11 | *(proposed 16 Dec 2026)* The audit log proves its own integrity: a per-org hash chain in the existing `activity` table, written in the same transaction as the entry and checked by a scheduled job (FNFR-99). No separate ledger or new service | Database grants cannot stop the table owner; a chain makes a change visible with what we already run | An outside party must verify the log without trusting our database: publish the latest hash somewhere we do not control |

## 5 · Phases

Phases 0–3 record the original build. Phase 4 holds what is left; it has no dates.

### Phase 0 · Engineering lanes on Rust: 26 Nov → 11 Dec

Repo layout: the root keeps factory-board's layout (`skills/`, `scripts/`, `hooks/`, `workflows/`,
`tests/`) so upstream fixes still merge. `factory-cli/`, `console/` and `crews/` are added alongside, and these docs
stay in `docs/`.

1. **Import** super-board at `EricTechPro/super-board@d0b7d5a` into the repo root, leaving `docs/`
   as it is. Keep its LICENSE and credit it as upstream.
2. **Strip** what the factory doesn't use, together with its tests:
   - `factory-run.sh` (claude-p backend)
   - `factory-board-codex-*.sh` and `factory-host.sh`
   - readme-sync, the landing site and `pages.yml`
   - Windows and Python 3.9/3.10 from the CI matrix
3. **`factory` crate** (`factory-cli/`):
   - **Dependencies:** clap, serde/serde_json, anyhow, regex, globset. Shell out to `gh` and `git`. No tokio,
     no GitHub SDK.
   - **Build:** release profile with lto and strip. Cross-compile for macOS arm64 and Linux arm64 (FNFR-74).
4. **Port behind shims.** Each old script path becomes `exec factory <subcommand> "$@"`, so skills,
   `workflows/factory-wave.js` and the existing 66 tests don't change. Hooks call
   `factory hook <name>` directly. Exit codes stay exactly as they are: 7 human merge, 8 needs you, 9 verify config,
   64 bad read, 78, 79 halt. Port order:
   1. the hooks (5 guards and cleanup-wt)
   2. `github-read`, `gh-guard`, `card`, `wave-plan`, `merge-gate`, `merge-policy`
   3. the remaining lane scripts
   4. `setup.py`, `install.sh` and `get.sh`, which become `factory onboard` and `factory install`. The Python version stays as a
      fallback until `test-setup.sh` passes.
5. **Lean lanes** (FNFR-06–08):
   - wave width 2, through the throttle config
   - model ladder: Haiku classify, Sonnet build/QA, Opus only for high-complexity review
   - lane worktrees get a lean settings file with only the `factory` hooks, controlled by a `lean_lanes` flag

**Exit:** `bash tests/run-safety.sh` green. Old and new hooks give identical output on
`tests/fixtures`. FNFR-01 and FNFR-02 measured, and the FNFR-07 baseline set with a real 2-card wave.

### Phase 1 · Factory skills, GitHub process, pilot: 30 Nov → 18 Dec (runs alongside Phase 0)

1. **Skills**:
   - **`factory-rules`**: the adopter's rules (`docs/ADOPTER-CONTEXT.md` in the adopted repo) as checks. factory-build loads it,
     factory-review grades against it and `skills-ready` requires it.
   - **`factory-copy-review`**: locale and TenantConfig checks. factory-qa runs it on PRs that touch UI text.
   - **`factory-spec`** (FBR-12).
   - **`factory-launch`** (FBR-30, never publishes).
   - **Repo profiles** for the first products (since moved to `archive/skills/`).
   - **Agent identity in the lanes** (FBR-45, FNFR-39): each lane maps to an agent role in BRD §4.2.
     factory-board already prefixes comments with `[builder]`, `[qa]` and `[reviewer]`. Add a
     `Factory-Run: <run_id>` trailer to lane commits and the run id to handoff comments.
2. **GitHub process** (no new board column):
   - **Labels:** `dept:business`, `dept:marketing`, `dept:dev`, `lane:spec`, `lane:launch`,
     `release:customer-facing`, `needs:acceptance`.
   - **Issue templates** for business and marketing requests.
   - **Merge-policy category `business`** with `dept:business`/`needs:acceptance`. This needs config only, no code, because gate exit 7 already sends the PR to a human.
   - **`spec` and `launch` lanes**, routed by label like `qa`. The routing lives in
     `scripts/factory-wave-plan.sh`, `workflows/factory-wave.js` and
     `skills/factory-board/references/run.md`, which change together.
3. **Paperclip pilot** (decision D3, 30 Nov → 4 Dec). The owner installs it
   (`npx paperclipai onboard --yes`) with their own credentials. Then:
   1. Create one org with three agents: engineering with the factory skills, business analyst, marketing.
   2. Run 3 real requests through it.
   3. Measure idle RAM, RAM per run and cost per card.
4. **Adapter spike** (2 days, 7–8 Dec): call `execute(ctx)` from a tiny Bun script with a
   fake `ctx`, run one Claude Code task in a git worktree, and capture usage and cost. It passes if
   nothing calls a Paperclip server.
5. **Gate G1 (16 Dec):** choose A or C (§2) with the pilot and spike results. Answer D2 and D5.

**Exit:** a `dept:business` request on a sandbox repo produces dev cards, one card stops at
acceptance, and a `release:customer-facing` merge produces launch drafts. All of it runs through
GitHub and the lanes, before any console exists. The sandbox repo and Project are created only after
the owner confirms.

### Phase 2 · Console MVP: 4 Jan → 12 Feb (6 weeks, if G1 = C)

| Week | Delivers | FBR / FNFR |
|---|---|---|
| W1 (4 Jan) | Nuxt app skeleton, ZITADEL login, orgs, **principals (people and agents)**, memberships, roles, migrations, activity module; confirm FADR-08 | FBR-01, 05, 45, 52 · FNFR-30, 31, 38 |
| W2 | GitHub App: repo link, webhooks and poll fallback, card mirror; intake forms create GitHub issues | FBR-02, 10, 11, 24 · FNFR-12, 33 |
| W3 | Workers: queue, checkout, caps, adapter runs, cost ledger, **global daily spend cap** (until budgets land); agent roster from the role catalog, assign/reassign between people and agents, typed handoffs, run identity on GitHub | FBR-40, 43, 45–48, 50 · FNFR-06, 08, 11, 21, 39, 50, 95, 96 |
| W4 | Approvals and the "needs you" inbox: spec approval, business acceptance, launch review; email notifications | FBR-13, 22, 30, 60 · FNFR-81, 83 |
| W5 | Budgets with warning and hard stop; routines with the Friday summary; pause/stop controls | FBR-41, 42, 44, 51 · FNFR-22, 51 |
| W6 | Hardening: RBAC matrix, injection fixture, a11y, mobile e2e, perf seed; a one-week trial with the approver starts | FNFR-10, 14, 35, 80–82 |

**Exit:** every MVP `FBR` in groups A–C and E–G works on a developer Mac with the first product org. All
MVP `FNFR`s in §§2–4, 6, 7 and 9 pass, and the approver has used it for a week.

### Phase 3 · Crews and production host: 15 Feb → 19 Mar

1. **`crews/` service**:
   - FastAPI + crewAI, woken over NATS, with HMAC verification (FNFR-34).
   - Spec and launch crews built from the same skill text.
   - Eval sets with ≥ 10 cases each (FNFR-92). Apply FADR-05's flip rule after the evals run.
2. **Production host** (decision D4):
   - deploy with docker compose
   - daily off-machine backups and a restore drill (FNFR-23)
   - health checks and alerts (FNFR-62)
   - the 2-run load test (FNFR-09)
3. **Marketing routines**: weekly content-calendar draft, monthly SEO check (FBR-32).
4. **Agent performance review**: per-agent metrics computed weekly (FNFR-98), and the first monthly
   review of each agent role by its accountable human (FBR-49).

**Exit:** the full flow in §3.4 runs on the production host, the crews pass their evals, the first restore drill
is done, and every agent role has had one performance review.

### Phase 4 · Second org, production and governance

**D6 resolved (27 Nov 2026):** the team that started Werk030 chose its second org. Each adopter
makes this choice in its own docs.

**4.0 · Wave 1 additions (done)**
- Green/Yellow/Red classification in AGENTS.md ✓
- Work-item + audit-report templates ✓
- Technology register ✓
- `factory.yaml` template ✓
- Repo profile skill for the second org ✓ (now kept in that product's repo)
- D6 confirmed in docs ✓

**4.0b · Factory pipeline for product repos (done)**
- `factory factory-adopt <repo>`: symlinks factory skills and merges guard hooks into a product repo ✓
- `skills/factory-adopt/SKILL.md`: the interactive `/factory-adopt` wizard ✓
- `scripts/factory-org-bootstrap.sh`: creates an org and its repo links in the factory DB without the console UI ✓
- `scripts/factory-run-trigger.sh`: fires crew runs over NATS from the CLI ✓
- `docs/09-FACTORY-ADOPTION.md`: step-by-step adoption guide ✓
- Console pages `approvals/[id]`, `requests/new-business`, `requests/new-marketing` ✓

**4.1 · Production deploy (not done)**
- Docker Compose production files on a host the team chooses (D4), behind a TLS reverse proxy
- Runbook: deploy, rollback, restart
- Daily off-machine `pg_dump` backups, 14-day retention, a restore drill (FNFR-23)
- Observability: metrics, logs, health alerts (FNFR-62)
- A model provider with a DPA (FNFR-44, D5) and transactional email over SMTP
- Infisical config per environment

**4.2 · Second-org onboarding (not done)**
- `factory.yaml` validated on the first org, then applied to a second
- Second org created in the console; repo link added; agents hired (`docs/runbook/onboard-org.md`)
- Trust ladder: advance the org from step 1 → step 2 (CI) → step 3 (gate)
- First spec run end to end: business request → spec crew → proposed cards

**4.3 · Governance (not done)**
- OPA: evaluate the policies at runtime and move `requireOrgMember()` checks to Rego. Today OPA is
  lab only and never evaluated (`docs/RENAME-PLAN.md` §8.2)
- Scoring pipeline: sample 25% of agent runs against 5 labels
- Lessons register in the console
- CI that runs the verify commands, and `factory.yaml` enforced in it
- A third org

**F2 features (alongside 4.2–4.3)**
- Org dashboard (FBR-61)
- Duplicate request detection (FBR-14)
- Brand voice (FBR-33)
- Retention and DSAR export (FNFR-42, 43)
- One-action undo of agent config changes (FBR-47, FNFR-97)

**Exit:** two orgs run side by side, one spec run end to end on the second org, G1 metrics reported,
`factory.yaml` enforced in CI.

## 6 · Workstreams and ownership

| Stream | Phases | Writer | Files it owns |
|---|---|---|---|
| A · Rust port + lean lanes | 0 | Agent session 1 | `factory-cli/`, shims in `scripts/` and `hooks/`, settings snippets |
| B · Skills + GitHub process | 1 | Agent session 2 | `skills/factory-*`, templates, config, the three routing files |
| C · Console | 2 | Lanes, after G1 | `console/` |
| D · Crews + production host | 3 | Lanes plus the owner for the host | `crews/`, deploy files |

The owner is the integration owner and the only one who edits shared manifests and lockfiles and merges overlapping
work. At most 1–2 Opus agents run at once. Each writer gets its own worktree.

## 7 · Risks

| # | Risk | L | I | Mitigation |
|---|---|---|---|---|
| R1 | Factory work starves the team's product work | H | H | Phases 0–1 are mostly agent-run; Gate G1 can delay hands-on console work |
| R2 | Paperclip adapter depends on Paperclip server internals, or churns | M | M | Spike before committing; pin the exact version; contract test; `claude -p` fallback (§3.5) |
| R3 | Model terms or pricing don't fit unattended runs | M | H | Decision D5 before Phase 2 |
| R4 | Agent cost runaway | M | H | Run caps from Phase 0; global daily spend cap in W3; budgets in W5 |
| R5 | Prompt injection through requests or issues | M | H | FRN-06; outward actions need approval; red-team fixture (FNFR-35) |
| R6 | Console and GitHub drift apart | M | M | One home per fact; the console changes card status only through the GitHub API |
| R7 | Bus factor: only the owner can run it | H | M | Runbook in Phase 3; an engineer as second operator by Phase 4 |
| R8 | Scope creep into a "business suite" | M | M | Out-of-scope list in `01-BRD.md` §6; changes go through the BRD |
| R9 | A second runtime (Python/crewAI) adds weight | M | L | FADR-05 flip rule after evals |
| R10 | GitHub Free limits (no branch protection, no environment secrets) | M | M | `guard-protected-push` hook; GitHub App tokens instead of repo secrets for agents |

## 8 · Progress

- [x] 0.1 super-board imported at d0b7d5a, upstream credited `437ca79`
- [x] 0.2 Legacy/other-host files and tests removed; `bash tests/run-safety.sh` green `0c64e60`
- [x] 0.3 `factory` crate + `factory hook *`; old/new outputs match on `tests/fixtures` `d4fedde`
- [x] 0.4 Board/GitHub core scripts behind shims `263a638`
- [x] 0.5 Remaining lane scripts behind shims `8930014`
- [x] 0.6 `factory onboard` / `factory install`; `test-setup.sh`, `test-install.sh` green `6f3b465`
- [x] 0.7 Lean lanes; FNFR-01/02 measured; FNFR-07 baseline set `f7f9fc3`

**Phase 0 retrospective (25 Nov 2026)**

Constraints discovered during the port that Phase 1+ should know:

- `scripts/factory-github-read.py` cannot be replaced with a bash shim — `approval.py` and `collect-state.py` import it as a Python module. Full Rust port deferred; `factory github-read` is the new shell entry point.
- `install.sh` and `get.sh` are distributable scripts that must work before the factory binary is installed; they delegate to factory when available but cannot be pure shims.
- Python scripts with dual lives (executable + importable module: `status.py`, `approval.py`, `skills-ready.py`, `collect-state.py`) keep their original module-level code; the factory delegation lives only in `if __name__ == '__main__':`.
- FNFR-74: CI checks macOS arm64 and Linux arm64; `.github/workflows/release.yml` builds release binaries for both and for Linux x86_64. First release: `v0.1.0` (8 Dec 2026).
- FNFR-07 baseline pending: the owner runs a 2-card wave with `max_workers: 2` and record peak RSS with `ps` sampling every 5 s.

- [x] 1.1 First skills (now `factory-spec`, `-launch`, `-rules`, `-copy-review`) + repo profiles `9cfb3f4`
- [x] 1.2 Labels, templates, `business` merge category, `spec`/`launch` lanes `9cfb3f4`
- [ ] 1.3 Paperclip pilot results written down (D3) — **withdrawn 16 Dec 2026**: D3 was decided without a pilot
- [ ] 1.4 Adapter spike result written down
- [~] 1.5 Gate G1 decided; D2 and D5 answered — option C decided 16 Dec 2026; D2 and D5 open
- [x] 2.1 Console W1: Nuxt 4 skeleton, ZITADEL, orgs, principals, memberships, activity
- [x] 2.2 Console W2: GitHub App, webhooks, card mirror, intake forms
- [x] 2.3 Console W3: workers, queue, adapter runs, cost ledger
- [x] 2.4 Console W4: approvals, inbox, notifications
- [x] 2.5 Console W5: budgets, routines, pause/stop (d64d805)
- [x] 2.6 Console W6: hardening, RBAC, a11y, mobile e2e, perf (b7ffade)
- [x] 3.1 crews/ scaffold: FastAPI+NATS+HMAC, spec crew, launch crew, evals (882f731)
- [~] 3.2 Production deploy files, runbook, backup scripts (D4) — compose files done (`docker/`, `eb1b677`); runbook and backup scripts outstanding
- [x] 3.3 Marketing routines: content-calendar, SEO check (FBR-32) (11e7c13)
- [x] 3.4 Agent performance metrics weekly computation (FBR-49, FNFR-98) (11e7c13)
- [x] 4.0 Wave 1 additions: lanes, templates, tech register, factory.yaml template, D6 confirmed
- [x] 4.0b Factory pipeline for product repos: factory factory-adopt, /factory-adopt wizard, org bootstrap, run trigger, adoption guide, UI pages (814546f, 78aeef7)
- [ ] 4.1 Production deploy: host, TLS, runbook, backups, observability, model provider
- [ ] 4.2 Second-org onboarding: factory.yaml validated, org created, trust ladder, first spec run
- [ ] 4.3 Governance: OPA evaluated at runtime, scoring, lessons register, CI
  - The CI part (verify commands on macOS arm64 and Linux arm64, lockfile, audit and gitleaks gates) is delivered by GSD Phase 2; `factory.yaml` enforcement stays here.

## 9 · Current work (30 Nov 2026)

The repo is being renamed from one company's internal factory to Werk030, a company-neutral
factory. Steps 0–4 of `docs/RENAME-PLAN.md` are done in code; step 5 (docs) and step 6 (final scan)
are in progress. Known gaps, such as the console run path not working end to end, are listed in
`docs/RENAME-PLAN.md` §8.

Open boxes: 1.4 (spike), 1.5 (D2 and D5), 3.2 (runbook, backups) and all of 4.1–4.3.

**How to orient a new session:** run `git log --oneline -10` to see what landed since you last
worked here, then read this section and `docs/RENAME-PLAN.md` before assuming any box is pending.

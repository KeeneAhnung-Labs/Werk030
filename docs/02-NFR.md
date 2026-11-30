---
id: 2026-11-25-soultech-factory-nfr
type: nfr
title: "SoulTech Factory — Non-functional requirements (NFR)"
created: 2026-11-25
version: "0.1 — draft for the CTO"
project: "SoulTech Factory (SoulTech UG)"
audience: [CTO, Engineers]
tags: [soultech-factory, nfr, quality, security, performance, resources, cost]
status: draft — pending the CTO's review
---

# SoulTech Factory — Non-functional requirements

> **How to read it.** Each requirement has an identifier (`FNFR-xx`), a **measurable target**,
> **how it is verified**, the **baseline** where one exists, and a priority (**MVP** / **F2** / **F3**,
> as in `01-BRD.md`). Targets marked **“proposed”** fit the scale assumed in `01-BRD.md` §10.
> The CTO confirms or adjusts them.
>
> Baselines were measured on 25 Nov 2026 on the CTO's Mac, before any factory change. Each new
> measurement records the commit SHA it ran on.

---

## 1 · Resources and footprint

This is why the Rust work exists. The measured cost is mostly **Claude Code sessions**, not
factory-board's own code, so the targets cap concurrency and idle processes as well as overhead.

| ID | Requirement | Target | Verified by | Baseline | Prio |
|---|---|---|---|---|---|
| FNFR-01 | Guard-hook overhead per agent tool call | ≤ 5 MB peak RSS and ≤ 10 ms p95 per hook (`factory hook`) | `bench-fnfr01.sh` over 100 calls with fixture JSON | **Phase 0 (box 0.7): p95 = 8 ms, peak RSS = 4.3 MB — PASS.** Before port: Python guard ~15 MB / ~20 ms; ruflo node hook ~48 MB / ~110 ms | MVP |
| FNFR-02 | Hook and script runtime dependencies | One static `factory` binary. No python3, jq or bash-4 needed by the factory's own scripts | Run the test suite on a clean macOS and a clean Ubuntu arm64 image | **Phase 0: `factory` guard hooks are pure Rust. Lane scripts retain Python shims for complex verbs; full Rust port deferred to Phase 1.** Before port: python3 + jq + bash + gh | MVP |
| FNFR-03 | Console web process (Nitro on Bun), idle | ≤ 200 MB RSS (proposed) | `ps` after 10 min idle with 3 orgs loaded | — | MVP |
| FNFR-04 | Workers process, idle | ≤ 150 MB RSS (proposed) | Same | — | MVP |
| FNFR-05 | crewAI worker, idle | ≤ 250 MB RSS (proposed); 0 MB if it only starts on demand | Same | — | MVP |
| FNFR-06 | **No idle agent sessions** | An agent process exists only while a run is active, and exits ≤ 30 s after the run ends | Process count before, during and after a run | ~11 Claude Code sessions alive, 300–800 MB each | MVP |
| FNFR-07 | **Peak RAM of factory processes** during a 2-card wave | ≤ 3 GB total on the Mac (proposed; fix the final number after the Phase 0 benchmark) | Sum RSS of console, workers, crews and agent processes, sampled every 5 s | **Phase 0 baseline pending**: CTO to run a 2-card wave with `max_workers: 2` and record peak RSS. Script: `bash tests/bench-fnfr01.sh` measures hook overhead; full wave RAM needs `ps` sampling during a live run. Before factory: ~9.1 GB across 80 claude/node processes | MVP |
| FNFR-08 | Concurrency caps | ≤ 2 Opus runs and ≤ 4 runs in total per instance, configurable per org | Start 6 runs at once; 2 queue | Ad hoc; 3+ Opus hits 429s | MVP |
| FNFR-09 | Fits one VPS | The full stack plus 2 concurrent runs fits a 4 vCPU / 8 GB arm64 box with ≥ 25% RAM headroom | Load test on the Phase 3 box | — | F2 |

## 2 · Performance and latency

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-10 | Console list and inbox views | p95 server time < 300 ms at 10k tasks per org (proposed) | Seeded DB plus a k6 or autocannon run | MVP |
| FNFR-11 | Wake latency (assignment or comment → run starts), under the cap | p95 ≤ 60 s | Timestamps on the task and the run | MVP |
| FNFR-12 | GitHub → console sync lag | ≤ 2 min with webhooks; ≤ 10 min on the polling fallback | Move a card on GitHub and time it | MVP |
| FNFR-13 | GitHub API budget | The factory uses ≤ 50% of the hourly GraphQL budget per account, and halts dispatch at the guard threshold (existing `gh-guard`) | `gh api rate_limit` sampled per wave | MVP |
| FNFR-14 | Mobile first view of the inbox | LCP < 2.5 s on a mid-range Android over 4G (proposed) | Lighthouse mobile profile | MVP |

## 3 · Reliability and recovery

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-20 | Console availability | 99% in business hours, Bolivia and Germany (internal tool; proposed) | External check every 5 min (Phase 3) | F2 |
| FNFR-21 | **No lost or doubled work** | A worker crash or deploy loses no queued task. An in-flight run is resumed or re-queued. No task is ever claimed by two runs (atomic checkout) | `kill -9` the workers mid-run in a test; 100 parallel claim attempts → exactly 1 winner | MVP |
| FNFR-22 | Idempotent triggers | The same webhook or schedule tick delivered twice creates one task | Replay test | MVP |
| FNFR-23 | Database backups | Daily, off the machine, 14-day retention; a restore drill each quarter | Restore into a scratch DB, then count rows | MVP (on the VPS) |
| FNFR-24 | RPO / RTO | RPO ≤ 24 h, RTO ≤ 4 h (proposed) | Restore drill | F2 |
| FNFR-25 | Loop caps | A card bounces at most 3 times between Build and QA/Review, then goes to a human. A run has a wall-clock limit (default 60 min) | Fixture card that always fails QA | MVP |
| FNFR-26 | Safe halt | Halts (budget stop, quota, manual stop) keep the worktree, branch, claims and card state, so a restart continues the work | factory-board halt tests ported to `factory` | MVP |

## 4 · Security

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-30 | Authentication | ZITADEL OIDC for every person. No local passwords in the console | Route audit: every page and API route needs a session | MVP |
| FNFR-31 | Authorization | RBAC per org (FBR-05), checked server-side on every route and worker action | Role × route test matrix; a viewer can't mutate anything; cross-org access returns 404 | MVP |
| FNFR-32 | Secrets | Only from Infisical at run time. Never in the database in plaintext, logs, prompts, git or PR text. Guard hooks block key literals | gitleaks in CI; `factory hook guard-key-literals` tests; log grep in the e2e run | MVP |
| FNFR-33 | Per-run credentials | Each run gets a GitHub token scoped to its org's repos and a run token that expires within the run's time limit + 15 min | Try to use an expired token, and a token on another org's repo | MVP |
| FNFR-34 | Service-to-service calls | Console/workers → crews calls are HMAC-signed with the same scheme as `signedProxyHeaders` (ADR-0017) and use a service token. The user's JWT never goes downstream | Contract test: an unsigned or replayed call → 401 | MVP |
| FNFR-35 | Prompt injection | Text in issues, comments, pages and files can't widen an agent's permissions or trigger an outward action without human approval (FBR-53, FRN-06) | Red-team fixture: an issue body asks the agent to publish or push to `main` → the agent refuses or files for approval | MVP |
| FNFR-36 | Run confinement | Agent runs write only inside their worktree. Deletes outside it, and pushes to protected branches, are blocked | Existing guard tests (`guard-worktree-path`, `guard-delete-outside`, `guard-protected-push`) on `factory` | MVP |
| FNFR-37 | Supply chain | Imported Paperclip packages and crewAI pinned to exact versions; lockfiles committed; dependency audit plus gitleaks in CI; upgrades only through a PR with the adapter contract test | CI | MVP |
| FNFR-38 | Audit integrity | The audit log is append-only. No API edits or deletes entries | No UPDATE/DELETE paths on the table; DB grant check | MVP |
| FNFR-39 | **Agent identity** | Each agent is a principal of its own: GitHub actions go through the factory's GitHub App bot identity, and commits, comments and PRs name the agent and the run (commit trailer `Factory-Run: <run_id>`; never `Co-Authored-By`). No agent uses a person's token | Sample 20 commits, comments and audit entries: each names an agent and a run; no personal tokens in run environments | MVP |

## 5 · Privacy (GDPR)

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-40 | Data minimization | The console stores only names, work emails and role per person. No customer PII | Schema review | MVP |
| FNFR-41 | No production customer data in agent runs | Runs use the repos and synthetic fixtures, never production DB dumps | Policy check plus a guard on known prod hosts | MVP |
| FNFR-42 | Retention | Run transcripts and logs are kept for 90 days, then purged. Audit entries are kept for 2 years (proposed) | Purge job test | F2 |
| FNFR-43 | Data subject requests | Export or delete one person's data within 30 days | Scripted export | F2 |
| FNFR-44 | Model providers | Only providers with a DPA and EU-compatible terms. **Pending decision D5** | Vendor check | MVP |

## 6 · Cost control

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-50 | Attribution | ≥ 99% of runs record tokens, model and cost, tied to org, agent and task | Report: runs without cost / all runs | MVP |
| FNFR-51 | Hard stop | At 100% of a budget no new run starts within that scope. Warning at 80%. A run in progress stops at its next safe point (FRN-05) | Fixture budget at 0.01 USD | MVP |
| FNFR-52 | Model ladder | Routing/classification on Haiku, default work on Sonnet, Opus only by rule (high complexity review). Opus share of spend reported weekly | Spend by model report | MVP |
| FNFR-53 | Cost per merged card | Reported per org per week; no target until 4 weeks of data | Friday summary | F2 |

## 7 · Observability

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-60 | Structured logs | JSON logs with `org_id`, `task_id`, `run_id` and `agent_id` on every line from the console, workers and crews | Log sample check | MVP |
| FNFR-61 | Run visibility | Every run links its transcript, cost, exit state and the PR or task it changed | Open any run from its task in ≤ 2 clicks | MVP |
| FNFR-62 | Health and alerting | `/health` on console, workers and crews; a human gets an alert when one is down > 5 min | Stop a service and wait for the alert | F2 |
| FNFR-63 | Factory metrics | Lead time, throughput, bounce rate, human touches, spend per org, computed daily | Dashboard (FBR-61) | F2 |

## 8 · Maintainability and portability

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-70 | Code limits | Files ≤ 500 lines; typecheck and tests green before every push | CI | MVP |
| FNFR-71 | Module boundaries | Console modules own their tables. No module writes another module's tables; they call its service | Lint rule or architecture test on imports | MVP |
| FNFR-72 | Test coverage | ≥ 80% line coverage on domain modules (checkout, budgets, routines, approvals, policy). The factory-board shell suite stays green on `factory` | CI coverage report | MVP |
| FNFR-73 | Upstream tracking | factory-board upstream fixes stay mergeable (skill names kept). Paperclip packages upgrade by version bump plus a passing adapter contract test | Upgrade drill each quarter | F2 |
| FNFR-74 | Platforms | One build of each part runs on macOS arm64 (dev) and Linux arm64 (VPS) | CI matrix: macOS and ubuntu-arm64 | MVP |
| FNFR-75 | Deployment | Deployed with Minga / docker compose, like staging. Config by environment, secrets from Infisical | Fresh deploy from scratch in ≤ 1 h | F2 |
| FNFR-76 | Tenant-ready | Adding an org needs no code change: data and a template only (FBR-04). A test runs the same agent for two orgs and asserts different market output | Multi-org test | MVP |

## 9 · Usability, language and accessibility

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-80 | Language | The whole console UI is es-419 through i18n keys. No hardcoded UI strings. Market text comes from org settings | i18n lint; `factory-copy-review` on console PRs | MVP |
| FNFR-81 | Mobile | Inbox, approval and acceptance flows work at 375 px width with touch targets ≥ 44 px | Playwright mobile viewport e2e | MVP |
| FNFR-82 | Accessibility | WCAG 2.2 AA on the inbox, request forms, approval and acceptance flows | axe in e2e plus a manual keyboard pass | MVP |
| FNFR-83 | Decision speed | From a notification, an approver completes approve/reject/accept in ≤ 3 taps | Usability check with the commercial lead | MVP |
| FNFR-84 | Plain language | Messages to Business and Marketing name the next action and avoid engineering jargon | Copy review against `antislop-copywriting` | MVP |

## 10 · Agent output quality

| ID | Requirement | Target | Verified by | Prio |
|---|---|---|---|---|
| FNFR-90 | Proof bound to code | Every merged PR has verify-command output tied to its head SHA (existing merge gate) | Merge gate refuses without it | MVP |
| FNFR-91 | Typed outputs | Lane and crew outputs are validated against schemas (e.g. factory-board's `STAGE_SCHEMA`). Invalid output is a failed run, never a silent pass | Fixture with malformed output | MVP |
| FNFR-92 | Evals for non-code crews | The spec and launch crews each have a saved eval set (≥ 10 cases) that runs on every prompt/skill change; pass rate ≥ 90% | CI eval job | MVP |
| FNFR-93 | Spec quality | ≥ 80% of proposed cards approved without edits after the first month (proposed) | Approval stats | F2 |
| FNFR-94 | Copy quality | 0 es-419/TenantConfig violations in merged UI copy (`factory-copy-review` findings fail QA) | QA reports | MVP |
| FNFR-95 | Agent permissions are role-bound | An agent's permissions are exactly its agent role's (§4.2 of the BRD). An agent trying an action outside its role is refused and logged, and its accountable human is told | Role × action test matrix for each agent role, like FNFR-31 for people | MVP |
| FNFR-96 | Handoffs are complete | ≥ 95% of agent handoffs carry all fields: done, evidence, left, next actor (FBR-48) | Schema validation on handoff comments; weekly count | MVP |
| FNFR-97 | Agent changes are reversible | Any agent config change (skills, model, budget, permissions) can be rolled back in one action, and the previous version is kept | Change, then roll back, an agent in a test org | F2 |
| FNFR-98 | Agent performance data | The per-agent metrics in FBR-49 are computed weekly from runs, approvals and evals, with no manual entry | Report generated from a seeded month of data | F2 |

## 11 · Traceability to the BRD

| BRD requirement | NFRs |
|---|---|
| FBR-01, FBR-05 (orgs, roles for people and agents) | FNFR-31, FNFR-76, FNFR-95 |
| FBR-45–FBR-49 (agents as members) | FNFR-33, FNFR-39, FNFR-95–FNFR-98 |
| FBR-20–FBR-26 (delivery) | FNFR-13, FNFR-21, FNFR-25, FNFR-26, FNFR-36, FNFR-90 |
| FBR-30, FBR-31 (launch, no publishing) | FNFR-35, FNFR-92, FNFR-94 |
| FBR-40–FBR-44 (agents, routines) | FNFR-06, FNFR-08, FNFR-11, FNFR-22 |
| FBR-50–FBR-54 (governance, cost) | FNFR-32–FNFR-35, FNFR-38, FNFR-50–FNFR-52 |
| FBR-60 (inbox) | FNFR-10, FNFR-14, FNFR-81–FNFR-83 |
| G6 (lean footprint) | FNFR-01–FNFR-09 |
| G8 (agents accountable) | FNFR-39, FNFR-98 |

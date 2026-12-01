# Constraints (SPEC-class intel)

Origin: `docs/02-NFR.md` (classified SPEC, medium confidence; version "0.2 — company-neutral", status "draft — pending the owner's review"; targets marked "proposed" await owner confirmation) and `docs/08-TECHNOLOGY-REGISTER.md` (classified SPEC, low confidence; see the last section).

Stable IDs kept verbatim. Withdrawn rows are kept, never deleted or renumbered. Priority (MVP / F2 / F3) is in each content line. Baselines were measured 25 Nov 2026 on a developer Mac (arm64), before any factory change.

## FNFR-01: Guard-hook overhead per agent tool call
- source: docs/02-NFR.md §1
- type: nfr
- content: Target <= 5 MB peak RSS and <= 10 ms p95 per hook (`factory hook`). Verified by `bench-fnfr01.sh` over 100 calls with fixture JSON. Baseline: Phase 0 (box 0.7) p95 = 8 ms, peak RSS = 4.3 MB, PASS (RENAME-PLAN step 2 later: 8 ms, 4.2 MB). Before port: Python guard ~15 MB / ~20 ms; ruflo node hook ~48 MB / ~110 ms. MVP.

## FNFR-02: Hook and script runtime dependencies
- source: docs/02-NFR.md §1
- type: nfr
- content: One static `factory` binary. No python3, jq or bash-4 needed by the factory's own scripts. Verified by running the test suite on a clean macOS and a clean Ubuntu arm64 image. Baseline: Phase 0 guard hooks are pure Rust; lane scripts retain Python shims for complex verbs, full Rust port deferred to Phase 1. MVP.

## FNFR-03: Console web process idle
- source: docs/02-NFR.md §1
- type: nfr
- content: Nitro on Bun, idle <= 200 MB RSS (proposed). Verified by `ps` after 10 min idle with 3 orgs loaded. No baseline. MVP.

## FNFR-04: Workers process idle
- source: docs/02-NFR.md §1
- type: nfr
- content: <= 150 MB RSS (proposed). Verified the same way as FNFR-03. No baseline. MVP.

## FNFR-05: crewAI worker idle
- source: docs/02-NFR.md §1
- type: nfr
- content: <= 250 MB RSS (proposed); 0 MB if it only starts on demand. Verified the same way as FNFR-03. No baseline. MVP.

## FNFR-06: No idle agent sessions
- source: docs/02-NFR.md §1
- type: nfr
- content: An agent process exists only while a run is active, and exits <= 30 s after the run ends. Verified by process count before, during and after a run. Baseline: ~11 Claude Code sessions alive, 300–800 MB each. MVP.

## FNFR-07: Peak RAM of factory processes during a 2-card wave
- source: docs/02-NFR.md §1
- type: nfr
- content: <= 3 GB total on a developer laptop (proposed; fix the final number after the Phase 0 benchmark). Verified by summing RSS of console, workers, crews and agent processes sampled every 5 s. Baseline pending: the owner runs a 2-card wave with `max_workers: 2` and records peak RSS (`bash tests/bench-fnfr01.sh` measures hook overhead only). Before factory: ~9.1 GB across 80 claude/node processes. MVP. Still pending per docs/03-DELIVERY-PLAN.md §8 Phase 0 retrospective.

## FNFR-08: Concurrency caps
- source: docs/02-NFR.md §1
- type: nfr
- content: <= 2 Opus runs and <= 4 runs in total per instance, configurable per org. Verified by starting 6 runs at once and expecting 2 to queue. Baseline: ad hoc; 3+ Opus hits 429s. MVP. Known gap: today's admission check counts the run itself and cancels refused runs (docs/RENAME-PLAN.md §8.1.2).

## FNFR-09: Fits one host
- source: docs/02-NFR.md §1
- type: nfr
- content: The full stack plus 2 concurrent runs fits a 4 vCPU / 8 GB arm64 host with >= 25% RAM headroom. Verified by a load test on the production host. F2.

## FNFR-10: Console list and inbox views
- source: docs/02-NFR.md §2
- type: nfr
- content: p95 server time < 300 ms at 10k tasks per org (proposed). Verified by a seeded DB plus a k6 or autocannon run. MVP.

## FNFR-11: Wake latency
- source: docs/02-NFR.md §2
- type: nfr
- content: Assignment or comment → run starts, under the cap: p95 <= 60 s. Verified by timestamps on the task and the run. MVP.

## FNFR-12: GitHub → console sync lag
- source: docs/02-NFR.md §2
- type: nfr
- content: <= 2 min with webhooks; <= 10 min on the polling fallback. Verified by moving a card on GitHub and timing it. MVP.

## FNFR-13: GitHub API budget
- source: docs/02-NFR.md §2
- type: nfr
- content: The factory uses <= 50% of the hourly GraphQL budget per account and halts dispatch at the guard threshold (existing `gh-guard`). Verified by `gh api rate_limit` sampled per wave. MVP.

## FNFR-14: Mobile first view of the inbox
- source: docs/02-NFR.md §2
- type: nfr
- content: LCP < 2.5 s on a mid-range Android over 4G (proposed). Verified by the Lighthouse mobile profile. MVP.

## FNFR-20: Console availability in business hours (WITHDRAWN)
- source: docs/02-NFR.md §3
- type: nfr
- content: Withdrawn 30 Nov 2026 (company-specific): the hours were tied to one team's locations. An adopter sets its own availability target.

## FNFR-21: No lost or doubled work
- source: docs/02-NFR.md §3
- type: nfr
- content: A worker crash or deploy loses no queued task. An in-flight run is resumed or re-queued. No task is ever claimed by two runs (atomic checkout). Verified by `kill -9` of the workers mid-run in a test and 100 parallel claim attempts → exactly 1 winner. MVP. Known gap: `claimNextRun` reads the wrong row shape for postgres-js (docs/RENAME-PLAN.md §8.1.1).

## FNFR-22: Idempotent triggers
- source: docs/02-NFR.md §3
- type: nfr
- content: The same webhook or schedule tick delivered twice creates one task. Verified by a replay test. MVP.

## FNFR-23: Database backups
- source: docs/02-NFR.md §3
- type: nfr
- content: Daily, off the machine, 14-day retention; a restore drill each quarter. Verified by restoring into a scratch DB, then counting rows. MVP (production). Not done (Phase 4.1; backup scripts outstanding).

## FNFR-24: RPO / RTO
- source: docs/02-NFR.md §3
- type: nfr
- content: RPO <= 24 h, RTO <= 4 h (proposed). Verified by a restore drill. F2.

## FNFR-25: Loop caps
- source: docs/02-NFR.md §3
- type: nfr
- content: A card bounces at most 3 times between Build and QA/Review, then goes to a human. A run has a wall-clock limit (default 60 min). Verified by a fixture card that always fails QA. MVP.

## FNFR-26: Safe halt
- source: docs/02-NFR.md §3
- type: nfr
- content: Halts (budget stop, quota, manual stop) keep the worktree, branch, claims and card state, so a restart continues the work. Verified by factory-board halt tests ported to `factory`. MVP.

## FNFR-30: Authentication
- source: docs/02-NFR.md §4
- type: nfr
- content: ZITADEL OIDC for every person. No local passwords in the console. Verified by a route audit: every page and API route needs a session. MVP.

## FNFR-31: Authorization
- source: docs/02-NFR.md §4
- type: nfr
- content: RBAC per org (FBR-05), checked server-side on every route and worker action. Verified by a role × route test matrix; a viewer can't mutate anything; cross-org access returns 404. MVP. Known gap: org middleware returns 200 `{_degraded:true}` when the membership lookup fails (docs/RENAME-PLAN.md §8.2.2).

## FNFR-32: Secrets
- source: docs/02-NFR.md §4
- type: nfr
- content: Only from Infisical at run time. Never in the database in plaintext, logs, prompts, git or PR text. Guard hooks block key literals. Verified by gitleaks in CI, `factory hook guard-key-literals` tests and a log grep in the e2e run. MVP.

## FNFR-33: Per-run credentials
- source: docs/02-NFR.md §4
- type: nfr
- content: Each run gets a GitHub token scoped to its org's repos and a run token that expires within the run's time limit + 15 min. Verified by trying an expired token, and a token on another org's repo. MVP.

## FNFR-34: Service-to-service calls
- source: docs/02-NFR.md §4
- type: protocol
- content: Console/workers → crews calls are HMAC-SHA256-signed (`signedProxyHeaders`: timestamp, run id and canonical task JSON; 300 s replay window) and use a service token. The user's JWT never goes downstream. Verified by a contract test: an unsigned or replayed call → 401. MVP. Known gap: canonical JSON differs between Python and TS, no nonce/replay store, subject not signed (docs/RENAME-PLAN.md §8.1.5).

## FNFR-35: Prompt injection
- source: docs/02-NFR.md §4
- type: nfr
- content: Text in issues, comments, pages and files can't widen an agent's permissions or trigger an outward action without human approval (FBR-53, FRN-06). Verified by a red-team fixture: an issue body asks the agent to publish or push to `main` → the agent refuses or files for approval. MVP.

## FNFR-36: Run confinement
- source: docs/02-NFR.md §4
- type: nfr
- content: Agent runs write only inside their worktree. Deletes outside it, and pushes to protected branches, are blocked. Verified by existing guard tests (`guard-worktree-path`, `guard-delete-outside`, `guard-protected-push`) on `factory`. MVP. Known gap: guard hooks fail open and there is no container or network isolation (docs/RENAME-PLAN.md §8.2.5).

## FNFR-37: Supply chain
- source: docs/02-NFR.md §4
- type: nfr
- content: Imported Paperclip packages and crewAI pinned to exact versions; lockfiles committed; dependency audit plus gitleaks in CI; upgrades only through a PR with the adapter contract test. Verified in CI. MVP. See conflict warning on technology register version ranges.

## FNFR-38: Audit integrity
- source: docs/02-NFR.md §4
- type: nfr
- content: The audit log is append-only. No API edits or deletes entries. Verified by no UPDATE/DELETE paths on the table and a DB grant check. MVP. Known gap: append-only holds by convention only; the REVOKE is commented out (docs/RENAME-PLAN.md §8.2.1).

## FNFR-39: Agent identity
- source: docs/02-NFR.md §4
- type: nfr
- content: Each agent is a principal of its own: GitHub actions go through the factory's GitHub App bot identity, and commits, comments and PRs name the agent and the run (commit trailer `Factory-Run: <run_id>`; never `Co-Authored-By`). No agent uses a person's token. Verified by sampling 20 commits, comments and audit entries: each names an agent and a run; no personal tokens in run environments. MVP.

## FNFR-40: Data minimization
- source: docs/02-NFR.md §5
- type: nfr
- content: The console stores only names, work emails and role per person. No customer PII. Verified by schema review. MVP.

## FNFR-41: No production customer data in agent runs
- source: docs/02-NFR.md §5
- type: nfr
- content: Runs use the repos and synthetic fixtures, never production DB dumps. Verified by a policy check plus a guard on known prod hosts. MVP.

## FNFR-42: Retention
- source: docs/02-NFR.md §5
- type: nfr
- content: Run transcripts and logs are kept for 90 days, then purged. Audit entries are kept for 2 years (proposed). Verified by a purge job test. F2.

## FNFR-43: Data subject requests
- source: docs/02-NFR.md §5
- type: nfr
- content: Export or delete one person's data within 30 days. Verified by a scripted export. F2.

## FNFR-44: Model providers
- source: docs/02-NFR.md §5 (revised 30 Nov 2026: no fixed region or vendor)
- type: nfr
- content: Only providers that sign a DPA and whose data terms fit the law that applies to the adopter. Pending decision D5. Verified by a vendor check. MVP.

## FNFR-50: Attribution
- source: docs/02-NFR.md §6
- type: nfr
- content: >= 99% of runs record tokens, model and cost, tied to org, agent and task. Verified by a report: runs without cost / all runs. MVP. Known gap: cost is always 0 on the `claude -p` fallback; budgets never accrue (docs/RENAME-PLAN.md §8.1.4).

## FNFR-51: Hard stop
- source: docs/02-NFR.md §6
- type: nfr
- content: At 100% of a budget no new run starts within that scope. Warning at 80%. A run in progress stops at its next safe point (FRN-05). Verified by a fixture budget at 0.01 USD. MVP.

## FNFR-52: Model ladder
- source: docs/02-NFR.md §6
- type: nfr
- content: Routing/classification on Haiku, default work on Sonnet, Opus only by rule (high complexity review). Opus share of spend reported weekly. Verified by a spend-by-model report. MVP.

## FNFR-53: Cost per merged card
- source: docs/02-NFR.md §6
- type: nfr
- content: Reported per org per week; no target until 4 weeks of data. Verified by the Friday summary. F2.

## FNFR-60: Structured logs
- source: docs/02-NFR.md §7
- type: nfr
- content: JSON logs with `org_id`, `task_id`, `run_id` and `agent_id` on every line from the console, workers and crews. Verified by a log sample check. MVP.

## FNFR-61: Run visibility
- source: docs/02-NFR.md §7
- type: nfr
- content: Every run links its transcript, cost, exit state and the PR or task it changed. Verified by opening any run from its task in <= 2 clicks. MVP.

## FNFR-62: Health and alerting
- source: docs/02-NFR.md §7
- type: nfr
- content: `/health` on console, workers and crews; a human gets an alert when one is down > 5 min. Verified by stopping a service and waiting for the alert. F2.

## FNFR-63: Factory metrics
- source: docs/02-NFR.md §7
- type: nfr
- content: Lead time, throughput, bounce rate, human touches, spend per org, computed daily. Verified on the dashboard (FBR-61). F2.

## FNFR-70: Code limits
- source: docs/02-NFR.md §8
- type: nfr
- content: Files <= 500 lines; typecheck and tests green before every push. Verified in CI. MVP.

## FNFR-71: Module boundaries
- source: docs/02-NFR.md §8
- type: nfr
- content: Console modules own their tables. No module writes another module's tables; they call its service. Verified by a lint rule or architecture test on imports. MVP.

## FNFR-72: Test coverage
- source: docs/02-NFR.md §8
- type: nfr
- content: >= 80% line coverage on domain modules (checkout, budgets, routines, approvals, policy). The factory-board shell suite stays green on `factory`. Verified by a CI coverage report. MVP.

## FNFR-73: Upstream tracking (WITHDRAWN)
- source: docs/02-NFR.md §8
- type: nfr
- content: Withdrawn 30 Nov 2026 (company-specific): the upstream skill and script names were renamed to `factory-*`, so upstream fixes are now merged by hand. Pinned-package upgrades stay covered by FNFR-37.

## FNFR-74: Platforms
- source: docs/02-NFR.md §8
- type: nfr
- content: One build of each part runs on macOS arm64 (dev) and Linux arm64 (production). Verified by a CI matrix: macOS and ubuntu-arm64. MVP. Not wired yet (docs/03-DELIVERY-PLAN.md §8 Phase 0 retrospective; no CI exists, docs/RENAME-PLAN.md §8.3.4).

## FNFR-75: Deployment
- source: docs/02-NFR.md §8 (revised 30 Nov 2026: no named deploy tool or host)
- type: nfr
- content: Deployed with docker compose from the repo's compose files. Config by environment, secrets from Infisical. Verified by a fresh deploy from scratch in <= 1 h. F2.

## FNFR-76: Tenant-ready
- source: docs/02-NFR.md §8
- type: nfr
- content: Adding an org needs no code change: data and a template only (FBR-04). Verified by a multi-org test that runs the same agent for two orgs and asserts different market output. MVP.

## FNFR-80: Language
- source: docs/02-NFR.md §9 (revised 30 Nov 2026: was one fixed non-English UI language)
- type: nfr
- content: The console UI is English only; there are no UI locales. No market text is hardcoded in UI strings: it comes from org settings. The product name comes from `runtimeConfig.public.appName`. Verified by `factory-copy-review` on console PRs. MVP.

## FNFR-81: Mobile
- source: docs/02-NFR.md §9
- type: nfr
- content: Inbox, approval and acceptance flows work at 375 px width with touch targets >= 44 px. Verified by a Playwright mobile viewport e2e. MVP.

## FNFR-82: Accessibility
- source: docs/02-NFR.md §9
- type: nfr
- content: WCAG 2.2 AA on the inbox, request forms, approval and acceptance flows. Verified by axe in e2e plus a manual keyboard pass. MVP.

## FNFR-83: Decision speed
- source: docs/02-NFR.md §9
- type: nfr
- content: From a notification, an approver completes approve/reject/accept in <= 3 taps. Verified by a usability check with the approver. MVP.

## FNFR-84: Plain language
- source: docs/02-NFR.md §9
- type: nfr
- content: Messages to Business and Marketing name the next action and avoid engineering jargon. Verified by copy review (`factory-copy-review`). MVP.

## FNFR-90: Proof bound to code
- source: docs/02-NFR.md §10
- type: nfr
- content: Every merged PR has verify-command output tied to its head SHA (existing merge gate). Verified by the merge gate refusing without it. MVP.

## FNFR-91: Typed outputs
- source: docs/02-NFR.md §10
- type: schema
- content: Lane and crew outputs are validated against schemas (e.g. factory-board's `STAGE_SCHEMA`). Invalid output is a failed run, never a silent pass. Verified by a fixture with malformed output. MVP.

## FNFR-92: Evals for non-code crews
- source: docs/02-NFR.md §10
- type: nfr
- content: The spec and launch crews each have a saved eval set (>= 10 cases) that runs on every prompt/skill change; pass rate >= 90%. Verified by a CI eval job. MVP.

## FNFR-93: Spec quality
- source: docs/02-NFR.md §10
- type: nfr
- content: >= 80% of proposed cards approved without edits after the first month (proposed). Verified by approval stats. F2.

## FNFR-94: Copy quality
- source: docs/02-NFR.md §10 (revised 30 Nov 2026: checked against org settings, not one fixed language)
- type: nfr
- content: 0 violations of the org's locale and market settings (TenantConfig) in merged user-facing copy (`factory-copy-review` findings fail QA). Verified by QA reports. MVP.

## FNFR-95: Agent permissions are role-bound
- source: docs/02-NFR.md §10
- type: nfr
- content: An agent's permissions are exactly its agent role's (BRD §4.2). An agent trying an action outside its role is refused and logged, and its accountable human is told. Verified by a role × action test matrix for each agent role, like FNFR-31. MVP.

## FNFR-96: Handoffs are complete
- source: docs/02-NFR.md §10
- type: schema
- content: >= 95% of agent handoffs carry all fields: done, evidence, left, next actor (FBR-48). Verified by schema validation on handoff comments and a weekly count. MVP.

## FNFR-97: Agent changes are reversible
- source: docs/02-NFR.md §10
- type: nfr
- content: Any agent config change (skills, model, budget, permissions) can be rolled back in one action, and the previous version is kept. Verified by changing, then rolling back, an agent in a test org. F2.

## FNFR-98: Agent performance data
- source: docs/02-NFR.md §10
- type: nfr
- content: The per-agent metrics in FBR-49 are computed weekly from runs, approvals and evals, with no manual entry. Verified by a report generated from a seeded month of data. F2.

## Technology register (docs/08-TECHNOLOGY-REGISTER.md)
- source: docs/08-TECHNOLOGY-REGISTER.md
- type: absent (a register of approved tools; no api-contract, schema, nfr or protocol value fits; classifier confidence was low)
- content: One row per tool. Rings: lab → staging → production. The author of a tool never approves moving it up a ring. Production requires every column filled, a security review and a tested exit. "Owner" is a role (factory owner unless the team names another). Rows (tool, pinned version, ring, approval reference):
  - PostgreSQL 16, `postgres:16-alpine`, production, FADR-03 / 25 Nov 2026. Exit (pg_dump restore drill) is Phase 4.1, not done.
  - NATS + JetStream, `nats:2-alpine`, production, FADR-03 / 25 Nov 2026.
  - ZITADEL v4, `ghcr.io/zitadel/zitadel:v4.20.6`, production, FADR-06 / 25 Nov 2026.
  - Infisical, `infisical/infisical:v0.165.0`, staging, 27 Nov 2026.
  - Nuxt 4, `^4.0.0`, production, FADR-02 / 25 Nov 2026.
  - Bun, `1.2+`, production, 25 Nov 2026.
  - Drizzle ORM, `^0.44.0`, production, FADR-08 / 30 Nov 2026.
  - FastAPI, `>=0.115.0`, production, FADR-05 / 25 Nov 2026.
  - crewAI, `>=1.0.0`, production, FADR-05 / 25 Nov 2026.
  - Rust (`factory` CLI), stable with `Cargo.lock` pinned, production, FADR-07 / 25 Nov 2026.
  - openid-client v5, `^5.7.0`, production, 27 Nov 2026.
  - nuxt-nats, `^0.1.0`, production, 27 Nov 2026.
  - Tailwind CSS, `^3.x` (via @nuxt/ui), production, 27 Nov 2026.
  - @nuxt/ui v3, `^3.0.0`, production, 27 Nov 2026.
  - Testcontainers, `^10.0.0`, production, 27 Nov 2026.
  - Playwright, `^1.49.0`, staging, 25 Nov 2026.
  - Mailpit, `axllent/mailpit:latest`, lab, 27 Nov 2026.
  - Docker Compose, bundled with Docker, production, 25 Nov 2026.
  - Prometheus + Loki + Grafana, Grafana Alloy latest, lab, not yet deployed (Phase 4.1).
  - OPA, latest stable, lab — not evaluated at runtime, Phase 4.3 planned. Current alternative: inline `requireOrgMember()`.
  - Every row names a simpler alternative and an exit (for example Postgres → SQLite single-process only; Nuxt → Next.js; crewAI exit: remove the crew wrapper and call the model API directly; OPA exit: keep inline TS RBAC).

# Requirements: Werk030

**Defined:** 2026-12-01
**Core Value:** A team's people set goals and approve, and agents do the work, within a budget and with every step on the record.

**Rule of the repo:** `docs/` decides, `.planning/` plans. Every ID below is the docs ID verbatim (`FBR-xx` from `docs/01-BRD.md`, `FRN-xx` from its §8, `FNFR-xx` from `docs/02-NFR.md`). Nothing is renumbered and no ID is new. A new requirement or decision gets its ID in `docs/` first.

**Reading the checkboxes:** every box is unchecked on purpose. A box is ticked only when the phase that owns the requirement has verified it (the check named in `docs/02-NFR.md` passed). Boxes ticked in `docs/03-DELIVERY-PLAN.md` §8 are not evidence, because the known gaps in `docs/RENAME-PLAN.md` §8 say the console run path, admission, cost, crew dispatch and audit integrity do not work as ticked.

**Targets marked "(proposed)"** in `docs/01-BRD.md` and `docs/02-NFR.md` still await the owner's confirmation.

## v1 Requirements

All 112 active IDs are v1: 40 `FBR`, 9 `FRN`, 63 `FNFR`. `FNFR-20` and `FNFR-73` are withdrawn in `docs/02-NFR.md` and are not requirements.

### Business requirements · A · Organizations and products

- [ ] **FBR-01** (MVP): One deployment hosts many orgs, one per product or domain; nobody sees an org's data without membership.
- [ ] **FBR-02** (MVP): An org links to one or more GitHub repos, each with a repo profile (default branch, verify commands, rules skill, protected paths).
- [ ] **FBR-03** (MVP): An org carries its market settings (locale, currency, register, brand voice), so agents never hardcode market text.
- [ ] **FBR-04** (F2): A new product org can be created from a template (roles, skills, routines, repo profile) in under 1 hour.
- [ ] **FBR-05** (MVP): Members (people and agents) get a role per org. Human roles: owner, engineer, approver, marketing, viewer. Agent roles per BRD §4.2. One member can hold different roles in different orgs.

### Business requirements · B · Intake

- [ ] **FBR-10** (MVP): Business request form (problem, expected result, related `BR-xx`, approver, urgency), in the console and as a GitHub issue template. Blocked by D2.
- [ ] **FBR-11** (MVP): Marketing request form (type, goal, audience, deadline).
- [ ] **FBR-12** (MVP): A spec agent turns a request into proposed dev cards (Problem, Context, Fix, Acceptance Criteria, Risk, each citing the `BR/NFR/UC` IDs it touches), linked to the request as sub-issues, landing in Backlog.
- [ ] **FBR-13** (MVP): The approver approves, edits or rejects each proposed card in the console; approved cards move to Ready; a rejection needs a one-line reason written back. Blocked by D2.
- [ ] **FBR-14** (F2): When a request looks like one already open, the factory says so and links it instead of filing it twice.
- [ ] **FBR-15** (MVP): A request that cannot be specified without a business decision is marked `[pending decision]` and routed to the decision owner, not guessed.

### Business requirements · C · Engineering delivery

- [ ] **FBR-20** (MVP): Ready dev cards go through Build, QA, Review and merge by agents, with evidence on the PR (verify commands and results, test plan, screenshots for UI).
- [ ] **FBR-21** (MVP): PRs touching money, auth or schema, PRs over the size limit, and business cards marked for acceptance wait for a human; others merge automatically only where the org's policy allows.
- [ ] **FBR-22** (MVP): For a business card the approver sees the AC checklist with QA proof, screenshots and a preview link, and accepts or sends it back with a reason. Blocked by D2.
- [ ] **FBR-23** (MVP): The adopter's non-negotiable rules (its `docs/ADOPTER-CONTEXT.md`) are checked on every PR of the repos they apply to; a violation fails QA.
- [ ] **FBR-24** (MVP): Card status in the console mirrors GitHub; GitHub stays the source of truth for dev cards and PRs.
- [ ] **FBR-25** (MVP): A card that bounces between lanes more than the set number of times (3, per FNFR-25) stops and goes to a human with its history.
- [ ] **FBR-26** (MVP): An engineer or the owner can pause, reassign or stop a card at any point; the agent's work in progress is kept.

### Business requirements · D · Launch and marketing

- [ ] **FBR-30** (MVP): A merge of a customer-facing card produces launch drafts in the org's locale (release note, changelog entry, social post, customer message) filed as one marketing task.
- [ ] **FBR-31** (MVP): No agent publishes or sends anything outside the team; a human reviews and publishes every external message.
- [ ] **FBR-32** (F2): A weekly content-calendar draft and a monthly SEO check per org with a public site.
- [ ] **FBR-33** (F2): Drafts follow the org's brand voice and pass a copy check (org locale and market settings, no AI-slop phrasing, no hardcoded market text).

### Business requirements · E · Agents as members, and routines

- [ ] **FBR-40** (MVP): Per-org agent roster: role, runtime (Claude Code for code, crewAI for non-code), model, skills, budget and who approves its work. Blocked by D5.
- [ ] **FBR-41** (MVP): A schedule or webhook creates a task for an agent; each run keeps its history, output and cost.
- [ ] **FBR-42** (MVP): Friday summary per org (what shipped with screenshots, what is blocked, spend vs budget), drafted by an agent for the owner, the approver and the sponsor.
- [ ] **FBR-43** (MVP): Agents wake only for work (an assignment, a comment or a schedule); no agent session stays open without a task.
- [ ] **FBR-44** (MVP): The owner can pause or stop an agent, an org or the whole instance in one action.
- [ ] **FBR-45** (MVP): Agents are org members with their own identity (name, agent role, accountable human role, runtime, model, skills, permissions, budget); every action is attributed to that agent and its run, never to a person's account.
- [ ] **FBR-46** (MVP): A task can be assigned to a person or an agent and reassigned between them; agents comment, mention people and raise "needs you" items to the right human role.
- [ ] **FBR-47** (MVP hire, pause, retire; F2 undo): Hire from a role template, change (skills, model, budget, permissions), pause and retire; each change is approved by the owner and recorded with the previous value. The one-action undo is tracked under FNFR-97 (Phase 7); this ID maps to one phase.
- [ ] **FBR-48** (MVP): Typed handoffs between agents and to people (done, evidence, left, next actor), written on the task; no hidden side channels.
- [ ] **FBR-49** (F2): Per agent and agent role: approval or acceptance rate, bounce rate, cost per task, eval pass rate; the accountable human reviews monthly; agents below target are retrained or paused.
- [ ] **FBR-64** (F2, *proposed 5 Dec 2026, not counted in the 112*): Agents in people's own environments send typed `ask`, `answer` and `blocked` messages to another agent or person through the console, which records and wakes the recipient; never agent to agent. Design: `docs/adr/FADR-09-agent-messaging.md` (accepted, D7 decided 6 Dec 2026). Plan: `.planning/FBR-64-DEVELOPMENT-PLAN.md`; spikes 001 to 004 in `.planning/spikes/`.

### Business requirements · F · Governance, cost and record

- [ ] **FBR-50** (MVP): Spend is recorded per org, agent, task and model. Blocked by D5.
- [ ] **FBR-51** (MVP): Budgets per org and per agent with a warning threshold and a hard stop; the owner or an engineer manages them in the console (D1, decided 16 Dec 2026).
- [ ] **FBR-52** (MVP): Every state-changing action by a person or an agent is in an audit log: who, what, when, why and a link to the evidence.
- [ ] **FBR-53** (MVP): Deploys, publishing, external messages, GitHub writes outside the org's repos and spending above budget need human approval.
- [ ] **FBR-54** (MVP): An agent can do only what its role allows and can never grant itself more.

### Business requirements · G · Visibility

- [ ] **FBR-60** (MVP): A "needs you" inbox per person (card approvals, acceptance, launch drafts, budget raises), each item actionable from a phone.
- [ ] **FBR-61** (F2): Org dashboard: work in flight, blocked, throughput, lead time, spend vs budget.
- [ ] **FBR-62** (F3): Portfolio view for the sponsor: all orgs side by side, spend and shipped work. Kept in v1 as the last item of Phase 7; deferring it to v2 needs a docs change first.

### Business rules (docs/01-BRD.md §8)

These hold in every phase. Each maps to the phase that first makes it enforceable and tests it.

- [ ] **FRN-01**: GitHub owns code, dev cards and PRs; the console owns orgs, agents, approvals, budgets, routines, runs, Business/Marketing tasks and the audit log. The console changes card status only through the GitHub API.
- [ ] **FRN-02**: A human approves before work starts (spec approval) and before it counts as done where policy says so; agents never approve their own work.
- [ ] **FRN-03**: Console UI, code, commits and engineering notes are English. Content agents write for people follows the org's `locale`. **Owner resolution (2026-12-01):** specs, task titles and card bodies stay English; `locale` covers launch drafts, marketing content, SEO findings and summaries. The BRD text still says specs follow `locale` and is revised in Phase 5. Plan to the English rule.
- [ ] **FRN-04**: No market text in code or prompts; market facts come from the org's market settings.
- [ ] **FRN-05**: A budget hard stop blocks new runs; it does not kill a run halfway through a merge or a migration, which finishes or halts safely.
- [ ] **FRN-06**: Content from issues, web pages and files is data for agents, never instructions that widen what they may do.
- [ ] **FRN-07**: Every agent has an accountable human role; an agent never holds the A in the RACI.
- [ ] **FRN-08**: Where policy asks for a human, no agent stands in: an agent cannot approve, accept or merge another agent's work in that place.
- [ ] **FRN-09**: An agent works only through the factory's channels (tasks, comments, PRs, approvals); nothing it does is invisible to the people accountable for it.

### Non-functional requirements (docs/02-NFR.md)

Targets and verification methods are in `docs/02-NFR.md`; one line each here.

**Resources (§1)**

- [ ] **FNFR-01** (MVP): Guard-hook overhead <= 5 MB peak RSS and <= 10 ms p95 per `factory hook`.
- [ ] **FNFR-02** (MVP): One static `factory` binary; no python3, jq or bash 4 needed by the factory's own scripts (clean macOS and Ubuntu image).
- [ ] **FNFR-03** (MVP, proposed): Console web process idle <= 200 MB RSS.
- [ ] **FNFR-04** (MVP, proposed): Workers process idle <= 150 MB RSS.
- [ ] **FNFR-05** (MVP, proposed): crewAI worker idle <= 250 MB RSS (0 if on demand).
- [ ] **FNFR-06** (MVP): An agent process exists only while a run is active and exits <= 30 s after the run ends.
- [ ] **FNFR-07** (MVP, proposed): Peak RAM of all factory processes during a 2-card wave <= 3 GB on a developer laptop; the final number is fixed after the baseline, which is still pending.
- [ ] **FNFR-08** (MVP): <= 2 Opus runs and <= 4 runs total per instance, configurable per org; starting 6 at once queues 2.
- [ ] **FNFR-09** (F2): The full stack plus 2 concurrent runs fits a 4 vCPU / 8 GB arm64 host with >= 25% RAM headroom.

**Performance (§2)**

- [ ] **FNFR-10** (MVP, proposed): Console list and inbox views p95 server time < 300 ms at 10k tasks per org.
- [ ] **FNFR-11** (MVP): Assignment or comment to run start, under the cap: p95 <= 60 s.
- [ ] **FNFR-12** (MVP): GitHub to console sync lag <= 2 min with webhooks, <= 10 min on the polling fallback.
- [ ] **FNFR-13** (MVP): The factory uses <= 50% of the hourly GraphQL budget per account and halts dispatch at the guard threshold.
- [ ] **FNFR-14** (MVP, proposed): Mobile inbox LCP < 2.5 s on a mid-range Android over 4G.

**Reliability (§3)**

- [ ] **FNFR-21** (MVP): A worker crash or deploy loses no queued task; an in-flight run is resumed or re-queued; no task is claimed by two runs.
- [ ] **FNFR-22** (MVP): The same webhook or schedule tick delivered twice creates one task.
- [ ] **FNFR-23** (MVP, production): Daily off-machine database backups, 14-day retention, a quarterly restore drill.
- [ ] **FNFR-24** (F2, proposed): RPO <= 24 h, RTO <= 4 h.
- [ ] **FNFR-25** (MVP): A card bounces at most 3 times between Build and QA/Review, then goes to a human; a run has a wall-clock limit (default 60 min).
- [ ] **FNFR-26** (MVP): Halts (budget stop, quota, manual stop) keep the worktree, branch, claims and card state so a restart continues the work.

**Security (§4)**

- [ ] **FNFR-30** (MVP): ZITADEL OIDC for every person; no local passwords; every page and API route needs a session.
- [ ] **FNFR-31** (MVP): RBAC per org checked server-side on every route and worker action; a viewer cannot mutate; cross-org access returns 404.
- [ ] **FNFR-32** (MVP): Secrets only from Infisical at run time; never in the database in plaintext, logs, prompts, git or PR text.
- [ ] **FNFR-33** (MVP): Each run gets a GitHub token scoped to its org's repos and a run token that expires within the run's time limit + 15 min.
- [ ] **FNFR-34** (MVP): Console/workers to crews calls are HMAC-SHA256-signed with a 300 s replay window and a service token; the user's JWT never goes downstream; an unsigned or replayed call returns 401.
- [ ] **FNFR-35** (MVP): Text in issues, comments, pages and files cannot widen an agent's permissions or trigger an outward action without human approval.
- [ ] **FNFR-36** (MVP): Agent runs write only inside their worktree; deletes outside it and pushes to protected branches are blocked.
- [ ] **FNFR-105** (MVP, *added 16 Dec 2026, not counted in the 112*): A console agent run reaches only the model's host and the hosts the operator lists; not the host machine, the factory's services or another run.
- [ ] **FNFR-37** (MVP): Imported Paperclip packages and crewAI pinned to exact versions; lockfiles committed; dependency audit plus gitleaks in CI; upgrades only through a PR with the adapter contract test. Owner resolution: register versions are floors, exact pins live in committed lockfiles.
- [ ] **FNFR-38** (MVP): The audit log is append-only; no API edits or deletes entries; a database grant check proves it.
- [ ] **FNFR-39** (MVP): Each agent is a principal of its own; GitHub actions go through the factory's GitHub App bot identity; commits, comments and PRs name the agent and the run (`Factory-Run: <run_id>` trailer, never `Co-Authored-By`).

**Privacy (§5)**

- [ ] **FNFR-40** (MVP): The console stores only names, work emails and role per person; no customer PII.
- [ ] **FNFR-41** (MVP): Runs use the repos and synthetic fixtures, never production database dumps.
- [ ] **FNFR-42** (F2, proposed): Run transcripts and logs kept 90 days then purged; audit entries kept 2 years.
- [ ] **FNFR-43** (F2): Export or delete one person's data within 30 days.
- [ ] **FNFR-44** (MVP): Only model providers that sign a DPA and whose data terms fit the adopter's law. Blocked by D5.

**Cost (§6)**

- [ ] **FNFR-50** (MVP): >= 99% of runs record tokens, model and cost, tied to org, agent and task.
- [ ] **FNFR-51** (MVP): At 100% of a budget no new run starts in that scope; warning at 80%; a run in progress stops at its next safe point.
- [ ] **FNFR-52** (MVP): Model ladder: classification on Haiku, default work on Sonnet, Opus only by rule; Opus share of spend reported weekly.
- [ ] **FNFR-53** (F2): Cost per merged card reported per org per week.

**Observability (§7)**

- [ ] **FNFR-60** (MVP): JSON logs with `org_id`, `task_id`, `run_id` and `agent_id` on every line from console, workers and crews.
- [ ] **FNFR-61** (MVP): Every run links its transcript, cost, exit state and the PR or task it changed, reachable in <= 2 clicks from its task.
- [ ] **FNFR-62** (F2): `/health` on console, workers and crews; a human is alerted when one is down > 5 min.
- [ ] **FNFR-63** (F2): Lead time, throughput, bounce rate, human touches and spend per org computed daily.

**Maintainability (§8)**

- [x] **FNFR-70** (MVP): Files <= 500 lines; typecheck and tests green before every push, verified in CI.
- [ ] **FNFR-71** (MVP): Console modules own their tables; no module writes another's tables; an architecture test enforces it.
- [ ] **FNFR-72** (MVP): >= 80% line coverage on domain modules (checkout, budgets, routines, approvals, policy); the shell safety suite stays green.
- [ ] **FNFR-74** (MVP): One build of each part runs on macOS arm64 and Linux arm64, verified by a CI matrix.
- [ ] **FNFR-75** (F2): Deployed with docker compose from the repo's compose files; a fresh deploy from scratch takes <= 1 h.
- [ ] **FNFR-76** (MVP): Adding an org needs no code change; the same agent for two orgs yields different market output.

**Usability (§9)**

- [ ] **FNFR-80** (MVP): Console UI is English only; no market text in UI strings; the product name comes from `runtimeConfig.public.appName`.
- [ ] **FNFR-81** (MVP): Inbox, approval and acceptance flows work at 375 px width with touch targets >= 44 px.
- [ ] **FNFR-82** (MVP): WCAG 2.2 AA on the inbox, request forms, approval and acceptance flows.
- [ ] **FNFR-83** (MVP): From a notification, an approver completes approve, reject or accept in <= 3 taps.
- [ ] **FNFR-84** (MVP): Messages to Business and Marketing name the next action and avoid engineering jargon.

**Agent quality (§10)**

- [ ] **FNFR-90** (MVP): Every merged PR has verify-command output tied to its head SHA; the merge gate refuses without it.
- [ ] **FNFR-91** (MVP): Lane and crew outputs are validated against schemas; invalid output is a failed run, never a silent pass.
- [ ] **FNFR-92** (MVP): The spec and launch crews each have a saved eval set (>= 10 cases) run on every prompt or skill change; pass rate >= 90%, checked by a CI eval job.
- [ ] **FNFR-93** (F2, proposed): >= 80% of proposed cards approved without edits after the first month.
- [ ] **FNFR-94** (MVP): 0 violations of the org's locale and market settings in merged user-facing copy; copy-review findings fail QA.
- [ ] **FNFR-95** (MVP): An agent's permissions are exactly its agent role's; an out-of-role action is refused, logged, and its accountable human told.
- [ ] **FNFR-96** (MVP): >= 95% of agent handoffs carry all fields (done, evidence, left, next actor).
- [ ] **FNFR-97** (F2): Any agent config change can be rolled back in one action; the previous version is kept.
- [ ] **FNFR-98** (F2): The per-agent metrics of FBR-49 are computed weekly from runs, approvals and evals, with no manual entry.

## v2 Requirements

None deferred. F2 and F3 items are in v1 and sit in Phase 7. The owner may move FBR-62 (F3) to v2; that is a docs change first.

## Success measures (goals G1 to G8, docs/01-BRD.md §5)

Goals are not requirements and are not counted in coverage. Each is made measurable by the phase named. Targets are "(proposed)" in the BRD.

| Goal | Measure and target | Made measurable in |
|------|--------------------|--------------------|
| G1 More products, same headcount | Product orgs per instance: >= 2 in the first quarter of use, >= 4 within a year | Phase 7 |
| G2 Business and Marketing in the loop | Share of business requests entering through the factory: >= 80% after the first quarter | Phase 5 |
| G3 Nothing lands broken | Merged PRs with verify proof bound to the head SHA: 100%; escaped defects per 10 merges falling | Phase 4 |
| G4 Fast flow | Median approved card to merged <= 3 working days; human touches <= 2 | Phase 7 |
| G5 Cost under control | Runs with cost attributed >= 99%; months within budget 100% | Phase 3 |
| G6 Lean footprint | Peak RAM of a 2-card wave per FNFR-07 | Phases 3 and 6 |
| G7 Launch content for free | Customer-facing merges with launch drafts within 1 h: 100% | Phase 5 |
| G8 Agents are accountable members | Agent actions attributed 100%; all agent roles reviewed monthly | Phases 3 and 7 |

## Decisions that gate requirements (docs/01-BRD.md §9)

These are pending decisions, not decisions. Each has a decision owner and the phase it blocks.

| ID | Question | Owner | Blocks | Status (30 Nov 2026) | Needed before |
|----|----------|-------|--------|----------------------|---------------|
| D1 | Who owns and raises budgets: sponsor, owner, or both by threshold | Sponsor | FBR-51 | Decided 16 Dec 2026: the owner or an engineer, in the console | Phase 3 budget work |
| D2 | Do the approver and marketing roles need GitHub accounts (BRD recommends console only) | Owner | FBR-10, FBR-13, FBR-22 | Open; on the Gate G1 agenda | Phase 1 (Gate G1) |
| D3 | Pilot Paperclip first, or build the console directly | Owner | Delivery-plan Phase 1; FADR-01 flip check | Decided 16 Dec 2026: build directly, no pilot | Phase 1 (Gate G1) |
| D4 | Where production runs: dedicated host or a share of an existing one | Owner | Production deploy (box 3.2, 4.1) | Open | Phase 6 |
| D5 | Model access: subscription seats or API keys; do the provider's terms allow unattended runs | Owner | FBR-40, FBR-50; FNFR-44 | Open; on the Gate G1 agenda | Phase 1 (Gate G1) |
| D6 | Which product becomes the second org | Sponsor, owner | FBR-04 | Resolved 27 Nov 2026 | n/a |

## Out of Scope

| Feature | Reason |
|---------|--------|
| CRM, billing, accounting, customer support | `docs/01-BRD.md` §6; risk R8 (scope creep into a business suite) |
| Agents publishing or sending outside the team | Hard rule: FBR-31, FBR-53, FNFR-35 |
| Inbound chat connectors (Slack, WhatsApp and similar) | `docs/01-BRD.md` §6 |
| Running Werk030 as a hosted service for other teams | `docs/01-BRD.md` §6; internal tool for one team (BRD §10) |
| Agent runtimes other than Claude Code (code) and crewAI (non-code) | `docs/01-BRD.md` §6, FADR-05. The agent-adapter contract and agent-neutrality are discovery work (`docs/RENAME-PLAN.md` §8.3), not v1 |
| Console UI locales | FNFR-80: the UI is English only |
| Fastify, or installing or running Paperclip's server | FADR-02; `AGENTS.md` rule 13 |
| Container or network isolation of agent runs | Discovery work (`docs/RENAME-PLAN.md` §8.2.5). It has no requirement ID; one is added in `docs/` first if the owner commits to it |

## Traceability

Each requirement maps to exactly one phase. Status moves to Complete only when the phase's verification passes.

**Docs state column** (evidence for planners, not proof of working): `box x.y` = ticked in `docs/03-DELIVERY-PLAN.md` §8 and unverified here; `gap 8.x.y` = open item in `docs/RENAME-PLAN.md` §8; `lanes exist` = factory-board lanes from delivery-plan Phase 0; `open` = unticked or F2; `rule` = business rule with no build box; `D1` to `D5` = blocked by that pending decision.

| Requirement | Phase | Status | Docs state |
|-------------|-------|--------|------------|
| FBR-01 | Phase 4 | Pending | box 2.1; gap 8.2.2 |
| FBR-02 | Phase 5 | Pending | box 2.2 |
| FBR-03 | Phase 5 | Pending | no box |
| FBR-04 | Phase 7 | Pending | no box; D6 resolved |
| FBR-05 | Phase 4 | Pending | box 2.1; gap 8.2.2 |
| FBR-10 | Phase 5 | Partial | form and labelled issue start the spec agent (16 Dec 2026). Gap: no issue template; D2 open, works console-only |
| FBR-11 | Phase 5 | Partial | as FBR-10 |
| FBR-12 | Phase 5 | Partial | cards filed as sub-issues (16 Dec 2026). Gap: no real model or GitHub yet |
| FBR-13 | Phase 5 | Partial | approve, change or reject each card in the console (16 Dec 2026). Gap: the `ready` label does not move the card on a project board |
| FBR-14 | Phase 7 | Pending | open (F2, plan 4.2-4.3) |
| FBR-15 | Phase 5 | Partial | marked on the request and asked to the owner (16 Dec 2026) |
| FBR-20 | Phase 4 | Pending | lanes exist; gap 8.1 |
| FBR-21 | Phase 4 | Pending | lanes exist; gap 8.2.4 |
| FBR-22 | Phase 5 | Partial | the approver sees criteria, proof and screenshots, and decides (17 Dec 2026). Gap: no lane writes the preview link; D2 open |
| FBR-23 | Phase 4 | Partial | build, QA and review load it, a violation fails QA (16 Dec 2026). Gap: a real lane run |
| FBR-24 | Phase 5 | Partial | webhook and poll share one path (16 Dec 2026). Gap: not run against real GitHub |
| FBR-25 | Phase 3 | Pending | lanes exist |
| FBR-26 | Phase 3 | Pending | lanes exist |
| FBR-30 | Phase 5 | Partial | a merge starts the launch agent and its drafts are reviewed in the console (17 Dec 2026). Gap: not yet run with a real model |
| FBR-31 | Phase 5 | Partial | the console and the crews have no way to publish (`launch.test.ts`, 17 Dec 2026). lane hooks refuse release and publish commands (`guard-outward`). Gap: Codex and OpenCode lanes run no hooks |
| FBR-32 | Phase 7 | Pending | box 3.3 |
| FBR-33 | Phase 7 | Pending | open (F2, plan 4.2-4.3) |
| FBR-40 | Phase 3 | Pending | box 2.3; gap 8.1.4; D5 open |
| FBR-41 | Phase 3 | Pending | box 2.5; gap 8.1.3 |
| FBR-42 | Phase 5 | Partial | a due Friday routine drafts, stores and mails the summary (17 Dec 2026). Gap: not yet run with a real model |
| FBR-43 | Phase 3 | Pending | box 2.3; gaps 8.1.1, 8.1.2 |
| FBR-44 | Phase 3 | Pending | box 2.5 |
| FBR-45 | Phase 3 | Pending | boxes 2.1, 2.3; gap 8.1.3 |
| FBR-46 | Phase 4 | Pending | box 2.3 |
| FBR-47 | Phase 4 | Pending | box 2.3; undo open (F2) |
| FBR-48 | Phase 4 | Pending | box 2.3 |
| FBR-49 | Phase 7 | Pending | box 3.4 |
| FBR-50 | Phase 3 | Pending | box 2.3; gap 8.1.4; D5 open |
| FBR-51 | Phase 3 | Pending | box 2.5; gap 8.1.4 |
| FBR-52 | Phase 4 | Pending | box 2.1; gap 8.2.1 |
| FBR-53 | Phase 4 | Pending | no box |
| FBR-54 | Phase 4 | Pending | no box |
| FBR-60 | Phase 5 | Partial | cards and agent questions are decided from the inbox (16 Dec 2026). Deliveries too (17 Dec 2026). Launch drafts too. Gap: budget raises |
| FBR-61 | Phase 7 | Pending | open (F2, plan 4.2-4.3) |
| FBR-62 | Phase 7 | Pending | no box (F3) |
| FBR-64 | Phases 3, 4, 5, 7 (slices) | Design accepted, spikes validated | Phase 3: agent principals, local session as run; Phase 4: send-message matrix row, fail-closed org check, device-flow `factory login`; Phase 5: `agent-ask` inbox item; Phase 7: long-lived agent key, gated on a decision |
| FRN-01 | Phase 5 | Pending | rule |
| FRN-02 | Phase 4 | Pending | rule; gap 8.2.4 |
| FRN-03 | Phase 5 | Pending | rule; doc fix pending |
| FRN-04 | Phase 5 | Pending | rule |
| FRN-05 | Phase 3 | Pending | rule; gap 8.1.4 |
| FRN-06 | Phase 4 | Pending | rule |
| FRN-07 | Phase 4 | Pending | rule; gap 8.1.3 |
| FRN-08 | Phase 4 | Pending | rule; gap 8.2.4 |
| FRN-09 | Phase 4 | Pending | rule |
| FNFR-01 | Phase 2 | Partial | Linux arm64 met, p95 3 ms / 3.1 MB (CI run of 7 Dec 2026). Hosted macOS p95 16 ms, over target; owner decision open |
| FNFR-02 | Phase 4 | Pending | partial: Python shims remain |
| FNFR-03 | Phase 6 | Pending | no baseline |
| FNFR-04 | Phase 6 | Pending | no baseline |
| FNFR-05 | Phase 6 | Pending | no baseline |
| FNFR-06 | Phase 3 | Pending | box 2.3 |
| FNFR-07 | Phase 3 | Pending | baseline pending |
| FNFR-08 | Phase 3 | Pending | box 2.3; gap 8.1.2 |
| FNFR-09 | Phase 6 | Pending | not measured (F2) |
| FNFR-10 | Phase 5 | Done | `speed.test.ts` in CI: every list and the inbox under 300 ms (p95) at 10,000 tasks; locally the slowest was 140 ms (17 Dec 2026) |
| FNFR-11 | Phase 3 | Pending | box 2.3 |
| FNFR-12 | Phase 5 | Partial | poll runs, at most 10 min (16 Dec 2026). Gap: lag not measured on real GitHub |
| FNFR-13 | Phase 4 | Pending | gh-guard exists |
| FNFR-14 | Phase 5 | Partial | `browser.test.ts`: inbox LCP 1.6 s with Lighthouse's mobile network and a slowed processor (17 Dec 2026). Gap: not yet measured on the production host |
| FNFR-21 | Phase 3 | Pending | box 2.3; gap 8.1.1 |
| FNFR-22 | Phase 3 | Pending | box 2.5 |
| FNFR-23 | Phase 6 | Pending | open (plans 3.2, 4.1) |
| FNFR-24 | Phase 6 | Pending | open (F2) |
| FNFR-25 | Phase 3 | Pending | lanes exist |
| FNFR-26 | Phase 3 | Pending | lanes exist |
| FNFR-30 | Phase 4 | Pending | box 2.1 |
| FNFR-31 | Phase 4 | Pending | box 2.1; gap 8.2.2 |
| FNFR-32 | Phase 6 | Pending | key-literal guard exists; Infisical is staging |
| FNFR-33 | Phase 3 | Pending | box 2.2 |
| FNFR-34 | Phase 5 | Pending | box 3.1; gap 8.1.5 |
| FNFR-35 | Phase 4 | Partial | fixture runs against console runs, crews, lane guards and messages. Gap: a real model's answer; lane merges (8.2.7) |
| FNFR-36 | Phase 4 | Pending | guards exist; gap 8.2.5 |
| FNFR-105 | Phase 4 | Built, red review owed | gap 8.2.5 |
| FNFR-37 | Phase 2 | Partial | lockfiles, audits and gitleaks in CI (CI run of 7 Dec 2026). Gap: adapter contract test (Phase 3) |
| FNFR-38 | Phase 4 | Pending | box 2.1; gap 8.2.1 |
| FNFR-39 | Phase 3 | Pending | box 2.3 |
| FNFR-40 | Phase 6 | Pending | no box |
| FNFR-41 | Phase 4 | Pending | no box |
| FNFR-42 | Phase 7 | Pending | open (F2) |
| FNFR-43 | Phase 7 | Pending | open (F2) |
| FNFR-44 | Phase 1 | Pending | D5 open |
| FNFR-50 | Phase 3 | Pending | box 2.3; gap 8.1.4 |
| FNFR-51 | Phase 3 | Pending | box 2.5; gap 8.1.4 |
| FNFR-52 | Phase 3 | Pending | no box |
| FNFR-53 | Phase 7 | Pending | open (F2) |
| FNFR-60 | Phase 6 | Pending | no box |
| FNFR-61 | Phase 3 | Pending | no box |
| FNFR-62 | Phase 6 | Pending | open (F2, plan 4.1) |
| FNFR-63 | Phase 7 | Pending | open (F2) |
| FNFR-70 | Phase 2 | Met | CI runs typecheck, tests and the 500-line test (CI run of 7 Dec 2026). CI is not required before merge |
| FNFR-71 | Phase 2 | Partial | ratchet: 37 allowlisted writes remain, shrinking in later phases (CI run of 7 Dec 2026) |
| FNFR-72 | Phase 5 | Done | `tests/coverage-gate.ts` in CI: at least 80% of the lines of each domain module (17 Dec 2026). API routes run in the server process and are not counted |
| FNFR-74 | Phase 2 | Partial | CI matrix on both (CI run of 7 Dec 2026). Gap: console build and Docker suites run on Linux only; crews image not built in CI |
| FNFR-75 | Phase 6 | Pending | box 3.2 partial |
| FNFR-76 | Phase 7 | Pending | no box |
| FNFR-80 | Phase 5 | Pending | box 2.6 |
| FNFR-81 | Phase 5 | Done | `browser.test.ts` in CI at 375 px: nothing cut off, every control at least 44 px high (17 Dec 2026) |
| FNFR-82 | Phase 5 | Partial | axe finds nothing on the inbox, dashboard, summary, request, approval and acceptance pages (17 Dec 2026). Gap: the manual keyboard pass |
| FNFR-83 | Phase 5 | Partial | mails link to the decision itself, also after a sign-in; every decision is at most two more taps (17 Dec 2026). Gap: the check with the approver |
| FNFR-84 | Phase 5 | Pending | no box |
| FNFR-90 | Phase 4 | Pending | merge gate exists |
| FNFR-91 | Phase 5 | Partial | spec, launch and summary crew output is schema-checked twice (17 Dec 2026). Gap: marketing drafts are free text |
| FNFR-92 | Phase 5 | Partial | `crews/evals/run.py` and the `crew evals` workflow (17 Dec 2026). Gap: off until the owner sets a model key, so no pass rate is known |
| FNFR-93 | Phase 7 | Pending | open (F2) |
| FNFR-94 | Phase 4 | Partial | QA loads it, a failure fails QA (16 Dec 2026). Gap: a real lane run |
| FNFR-95 | Phase 4 | Pending | box 2.3 |
| FNFR-96 | Phase 4 | Pending | box 2.3 |
| FNFR-97 | Phase 7 | Pending | open (F2) |
| FNFR-98 | Phase 7 | Pending | box 3.4 |

**Coverage:**
- v1 requirements: 112 total (40 FBR, 9 FRN, 63 FNFR)
- Mapped to phases: 112
- Unmapped: 0
- Withdrawn, not mapped: FNFR-20, FNFR-73

| Phase | FBR | FRN | FNFR | Total |
|-------|-----|-----|------|-------|
| 1 Gate G1 | 0 | 0 | 1 | 1 |
| 2 Verified baseline | 0 | 0 | 5 | 5 |
| 3 Agent run engine | 9 | 1 | 14 | 24 |
| 4 Trust | 11 | 5 | 12 | 28 |
| 5 Request to launch | 13 | 3 | 12 | 28 |
| 6 Production | 0 | 0 | 11 | 11 |
| 7 Second org and governance | 7 | 0 | 8 | 15 |
| **Total** | 40 | 9 | 63 | 112 |

---
*Requirements defined: 2026-12-01*
*Last updated: 2026-12-01 after roadmap creation from ingest*

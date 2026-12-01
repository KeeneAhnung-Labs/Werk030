# Requirements (PRD-class intel)

Origin: `docs/01-BRD.md` (classified PRD, medium confidence). Version "1.1 — company-neutral", status active.

ID convention: the heading is the stable source ID, verbatim (`FBR-xx`, `FRN-xx`, `G1`–`G8`, `D1`–`D6`). The synthesizer's default `REQ-{slug}` form was not used, because the owner requires source IDs to be preserved and no new IDs invented. Nothing here is renumbered.

Acceptance: the BRD gives no separate acceptance criteria per requirement. Where it gives none, `acceptance:` says absent. Priority (MVP / F2 / F3) is kept at the start of each description. Goals carry their metric and target in `acceptance:`. Verifiable targets for most FBRs live in `docs/02-NFR.md` (see `constraints.md` and the NFR traceability table at the end of this file).

Priorities: MVP = needed before the approver and marketing roles use it every day. F2 = before the second product org. F3 = maturity. Items marked [pending decision] wait on a business decision (section "Pending decisions").

## Scope and purpose (BRD §1, §6)
- source: docs/01-BRD.md §1, §6
- in scope: multi-product orgs; intake of Business/Marketing requests; spec generation and approval; engineering delivery (build → QA → review → merge with gates); business acceptance; launch drafts; routines (scheduled agent work); agent roster; budgets and cost; audit log; an English, mobile-friendly console.
- out of scope: CRM, billing, accounting and customer support; publishing to external channels by agents; inbound chat connectors (Slack, WhatsApp and similar); running Werk030 as a hosted service for other teams; agent runtimes other than Claude Code (code work) and crewAI (non-code work).
- vision: one factory where the team's people set goals and approve, and agents do the work: business requests become specs, specs become tested PRs, merges become launch content, for every product, within a budget, with every step on the record.

## Goals

## G1: More products, same headcount
- source: docs/01-BRD.md §5
- description: Goal. Product orgs served by one factory instance.
- acceptance: >= 2 in the first quarter of use, >= 4 within a year (proposed target)
- scope: goals

## G2: Business and Marketing in the loop
- source: docs/01-BRD.md §5
- description: Goal. Share of business requests entering through the factory (not chat).
- acceptance: >= 80% after the first quarter of use (proposed target)
- scope: goals

## G3: Nothing lands broken
- source: docs/01-BRD.md §5
- description: Goal. Merged PRs with verify proof bound to the head SHA; escaped defects (bugs filed within 14 days of a merge, per 10 merges).
- acceptance: 100% of merged PRs with proof; escaped defects falling month over month (proposed targets)
- scope: goals

## G4: Fast flow
- source: docs/01-BRD.md §5
- description: Goal. Median lead time approved card → merged for small cards; human touches per card (approve spec + accept/merge).
- acceptance: lead time <= 3 working days; human touches <= 2 (proposed targets)
- scope: goals

## G5: Cost under control
- source: docs/01-BRD.md §5
- description: Goal. Runs with cost attributed to org, agent and task; months closed within budget per org.
- acceptance: >= 99% attributed; 100% of months within budget (proposed targets)
- scope: goals

## G6: Lean footprint
- source: docs/01-BRD.md §5
- description: Goal. Peak RAM of factory processes during a 2-card wave.
- acceptance: per `docs/02-NFR.md` FNFR-07
- scope: goals

## G7: Launch content for free
- source: docs/01-BRD.md §5
- description: Goal. Customer-facing merges with launch drafts ready within 1 h.
- acceptance: 100% (proposed target)
- scope: goals

## G8: Agents are accountable members
- source: docs/01-BRD.md §5
- description: Goal. Agent actions attributed to an agent identity and run; agent roles with a monthly performance review.
- acceptance: 100% attributed; all roles reviewed monthly from Phase 3 (proposed targets)
- scope: goals

## Business requirements

### A · Organizations and products

## FBR-01: Many organizations in one deployment
- source: docs/01-BRD.md §7.A
- description: [MVP] One deployment hosts many organizations, one per product or domain. Tasks, agents, budgets, approvals and activity belong to one org, and nobody sees an org's data without membership. Justified by G1 and "many products on different domains" (owner, 25 Nov 2026).
- acceptance: absent (see FNFR-31, FNFR-76)
- scope: A · Organizations and products

## FBR-02: Org links to GitHub repos with a repo profile
- source: docs/01-BRD.md §7.A
- description: [MVP] An org links to one or more GitHub repos, each with a repo profile: default branch, verify commands, rules skill and protected paths. Source: `templates/ADOPTER-CONTEXT.md` → Products.
- acceptance: absent
- scope: A · Organizations and products

## FBR-03: Org market settings
- source: docs/01-BRD.md §7.A
- description: [MVP] An org carries its market settings (locale, currency, register, brand voice), so agents never hardcode market text. Source: FRN-04 (TenantConfig); multi-tenant from day one.
- acceptance: absent
- scope: A · Organizations and products

## FBR-04: New product org from a template
- source: docs/01-BRD.md §7.A
- description: [F2] A new product org can be created from a template (roles, skills, routines, repo profile) in under 1 hour. Source: G1.
- acceptance: under 1 hour (stated in the requirement)
- scope: A · Organizations and products

## FBR-05: Members get a role per org
- source: docs/01-BRD.md §7.A
- description: [MVP] Members, people and agents, get a role per org. Human roles: owner, engineer, approver, marketing, viewer. Agent roles: those in BRD §4.2. One member can hold different roles in different orgs.
- acceptance: absent (see FNFR-31, FNFR-95)
- scope: A · Organizations and products

### B · Intake

## FBR-10: Business request form
- source: docs/01-BRD.md §7.B
- description: [MVP] Business request form: problem, expected result, related `BR-xx` if known, approver, urgency. Available in the console and as a GitHub issue template. Revised 30 Nov 2026: no longer tied to one language. Source: Problem 2; "everything starts as an issue".
- acceptance: absent
- scope: B · Intake

## FBR-11: Marketing request form
- source: docs/01-BRD.md §7.B
- description: [MVP] Marketing request form: type (landing page, SEO, campaign, content), goal, audience, deadline. Revised 30 Nov 2026: no longer tied to one language. Source: Problem 2.
- acceptance: absent
- scope: B · Intake

## FBR-12: Spec agent turns a request into proposed dev cards
- source: docs/01-BRD.md §7.B
- description: [MVP] A spec agent turns a request into proposed dev cards: Problem, Context, Fix, Acceptance Criteria, Risk, each citing the `BR/NFR/UC` IDs it touches. Cards are linked to the request as sub-issues and land in Backlog. Source: factory-board ticket format.
- acceptance: absent (see FNFR-92, FNFR-93)
- scope: B · Intake

## FBR-13: Approver approves, edits or rejects each proposed card
- source: docs/01-BRD.md §7.B
- description: [MVP] The approver approves, edits or rejects each proposed card in the console. Approved cards move to Ready. A rejection needs a one-line reason, written back to the request.
- acceptance: absent (see FNFR-83)
- scope: B · Intake

## FBR-14: Duplicate request detection
- source: docs/01-BRD.md §7.B
- description: [F2] When a request looks like one already open, the factory says so and links it, instead of filing it twice.
- acceptance: absent
- scope: B · Intake

## FBR-15: Pending-decision requests routed to the decision owner
- source: docs/01-BRD.md §7.B
- description: [MVP] A request that can't be specified without a business decision is marked [pending decision] and routed to the decision owner (e.g. the sponsor), not guessed.
- acceptance: absent
- scope: B · Intake

### C · Engineering delivery

## FBR-20: Build → QA → Review → merge by agents with evidence
- source: docs/01-BRD.md §7.C
- description: [MVP] Ready dev cards go through Build → QA → Review → merge by agents, with evidence on the PR: verify commands and results, test plan, screenshots for UI. Source: factory-board (exists).
- acceptance: absent (see FNFR-90)
- scope: C · Engineering delivery

## FBR-21: Merge policy
- source: docs/01-BRD.md §7.C
- description: [MVP] PRs touching money, auth or schema, PRs over the size limit, and business cards marked for acceptance wait for a human. Others merge automatically only where the org's policy allows. Source: factory-board `merge_policy`.
- acceptance: absent
- scope: C · Engineering delivery

## FBR-22: Business acceptance
- source: docs/01-BRD.md §7.C
- description: [MVP] For a business card, the approver sees the AC checklist with QA proof, the screenshots and a preview link, and accepts or sends it back with a reason. Revised 30 Nov 2026: no longer tied to one language. Source: Problem 2; G3.
- acceptance: absent (see FNFR-83)
- scope: C · Engineering delivery

## FBR-23: Adopter rules checked on every PR
- source: docs/01-BRD.md §7.C
- description: [MVP] The adopter's rules (the adopted repo's `docs/ADOPTER-CONTEXT.md` → Non-negotiable rules; template in `templates/ADOPTER-CONTEXT.md`) are checked on every PR of the repos they apply to. A violation fails QA. Revised 30 Nov 2026: was one company's rule list. Source: `factory-rules` skill.
- acceptance: a violation fails QA (stated in the requirement)
- scope: C · Engineering delivery

## FBR-24: Console card status mirrors GitHub
- source: docs/01-BRD.md §7.C
- description: [MVP] Card status in the console mirrors GitHub, so nobody enters anything twice. GitHub stays the source of truth for dev cards and PRs. Source: FRN-01.
- acceptance: absent (see FNFR-12)
- scope: C · Engineering delivery

## FBR-25: Bounce cap
- source: docs/01-BRD.md §7.C
- description: [MVP] A card that bounces between lanes more than a set number of times stops and goes to a human with its history. Source: "Cap every loop before a human".
- acceptance: absent (set number is 3 in FNFR-25)
- scope: C · Engineering delivery

## FBR-26: Pause, reassign or stop a card
- source: docs/01-BRD.md §7.C
- description: [MVP] An engineer or the owner can pause, reassign or stop a card at any point, and the agent's work in progress is kept. Source: factory-board stop/halt.
- acceptance: absent (see FNFR-26)
- scope: C · Engineering delivery

### D · Launch and marketing

## FBR-30: Launch drafts on merge of a customer-facing card
- source: docs/01-BRD.md §7.D
- description: [MVP] A merge of a customer-facing card produces launch drafts in the org's locale: release note, changelog entry, a social post and a customer message (email or chat), filed as one marketing task. Revised 30 Nov 2026: locale from org settings. Source: Problem 3.
- acceptance: absent (G7: drafts within 1 h)
- scope: D · Launch and marketing

## FBR-31: No agent publishes or sends outside the team
- source: docs/01-BRD.md §7.D
- description: [MVP] No agent publishes or sends anything outside the team. A human reviews and publishes every external message. Source: hard rule.
- acceptance: absent (see FNFR-35)
- scope: D · Launch and marketing

## FBR-32: Marketing routines
- source: docs/01-BRD.md §7.D
- description: [F2] A weekly content-calendar draft and a monthly SEO check per org with a public site.
- acceptance: absent
- scope: D · Launch and marketing

## FBR-33: Brand voice and copy check
- source: docs/01-BRD.md §7.D
- description: [F2] Drafts follow the org's brand voice and pass a copy check: the org's locale and market settings, no AI-slop phrasing, no hardcoded market text. Revised 30 Nov 2026: locale from org settings. Source: brand consistency.
- acceptance: absent (see FNFR-94)
- scope: D · Launch and marketing

### E · Agents as members, and routines

## FBR-40: Per-org agent roster
- source: docs/01-BRD.md §7.E
- description: [MVP] Per org agent roster: role, runtime (Claude Code for code, crewAI for non-code), model, skills, budget and who approves its work. Source: org-chart idea (Paperclip).
- acceptance: absent
- scope: E · Agents and routines

## FBR-41: Routines
- source: docs/01-BRD.md §7.E
- description: [MVP] A schedule or webhook creates a task for an agent. Each run keeps its history, output and cost. Source: Problem 1.
- acceptance: absent (see FNFR-22)
- scope: E · Agents and routines

## FBR-42: Friday summary
- source: docs/01-BRD.md §7.E
- description: [MVP] Friday summary per org: what shipped (with screenshots), what's blocked, spend vs budget. Drafted by an agent for the owner, the approver and the sponsor.
- acceptance: absent
- scope: E · Agents and routines

## FBR-43: Agents wake only for work
- source: docs/01-BRD.md §7.E
- description: [MVP] Agents wake only for work: an assignment, a comment or a schedule. No agent session stays open without a task. Source: Problem 4 (RAM).
- acceptance: absent (see FNFR-06, FNFR-11)
- scope: E · Agents and routines

## FBR-44: Pause or stop in one action
- source: docs/01-BRD.md §7.E
- description: [MVP] The owner can pause or stop an agent, an org or the whole instance in one action. Source: safety.
- acceptance: absent
- scope: E · Agents and routines

## FBR-45: Agents are org members with their own identity
- source: docs/01-BRD.md §7.E
- description: [MVP] Agents are org members with their own identity: name, agent role (BRD §4.2), accountable human role, runtime, model, skills, permissions and budget. Every action is attributed to that agent and its run, never to a person's account.
- acceptance: absent (see FNFR-39; G8)
- scope: E · Agents and routines

## FBR-46: Agents and people share one work system
- source: docs/01-BRD.md §7.E
- description: [MVP] A task can be assigned to a person or an agent and reassigned between them. Agents comment, mention people and raise "needs you" items to the right human role, like a person would.
- acceptance: absent
- scope: E · Agents and routines

## FBR-47: Agent lifecycle
- source: docs/01-BRD.md §7.E
- description: [MVP (hire, pause, retire) · F2 (undo)] Hire from a role template, change (skills, model, budget, permissions), pause and retire. Each change is approved by the owner, recorded with the previous value, and can be undone in one action.
- acceptance: absent (see FNFR-97)
- scope: E · Agents and routines

## FBR-48: Typed handoffs
- source: docs/01-BRD.md §7.E
- description: [MVP] Typed handoffs between agents and to people: what was done, the evidence, what is left and who acts next. Written on the task, so there are no hidden side channels. Source: factory-board `[role] [label]` comments.
- acceptance: absent (see FNFR-96)
- scope: E · Agents and routines

## FBR-49: Agent performance review
- source: docs/01-BRD.md §7.E
- description: [F2] Per agent and agent role: approval or acceptance rate, bounce rate, cost per task, eval pass rate. The accountable human reviews it monthly. Agents below target are retrained (skill or model change) or paused. Source: G8.
- acceptance: absent (see FNFR-98)
- scope: E · Agents and routines

### F · Governance, cost and record

## FBR-50: Spend recorded
- source: docs/01-BRD.md §7.F
- description: [MVP] Spend is recorded per org, agent, task and model. Source: Problem 4.
- acceptance: absent (see FNFR-50)
- scope: F · Governance, cost and record

## FBR-51: Budgets with warning and hard stop
- source: docs/01-BRD.md §7.F
- description: [MVP] Budgets per org and per agent, with a warning threshold and a hard stop. Raising a budget needs the owner or the sponsor. Blocked by pending decision D1.
- acceptance: absent (see FNFR-51)
- scope: F · Governance, cost and record

## FBR-52: Audit log
- source: docs/01-BRD.md §7.F
- description: [MVP] Every state-changing action by a person or an agent is in an audit log: who, what, when, why and a link to the evidence. Source: "Decisions are written in the ticket".
- acceptance: absent (see FNFR-38)
- scope: F · Governance, cost and record

## FBR-53: Outward-facing actions need human approval
- source: docs/01-BRD.md §7.F
- description: [MVP] Deploys, publishing, external messages, GitHub writes outside the org's repos, and spending above budget need human approval. Source: hard rule.
- acceptance: absent (see FNFR-35)
- scope: F · Governance, cost and record

## FBR-54: Least privilege for agents
- source: docs/01-BRD.md §7.F
- description: [MVP] An agent can do only what its role allows and can never grant itself more.
- acceptance: absent (see FNFR-95)
- scope: F · Governance, cost and record

### G · Visibility

## FBR-60: "Needs you" inbox
- source: docs/01-BRD.md §7.G
- description: [MVP] A "needs you" inbox per person: everything waiting on them, such as card approvals, acceptance, launch drafts and budget raises. Each item can be acted on from a phone.
- acceptance: absent (see FNFR-10, FNFR-14, FNFR-81–FNFR-83)
- scope: G · Visibility

## FBR-61: Org dashboard
- source: docs/01-BRD.md §7.G
- description: [F2] Org dashboard: work in flight, blocked, throughput, lead time, spend vs budget. Source: G4, G5.
- acceptance: absent
- scope: G · Visibility

## FBR-62: Portfolio view for the sponsor
- source: docs/01-BRD.md §7.G
- description: [F3] Portfolio view: all orgs side by side, spend and shipped work. Source: G1.
- acceptance: absent
- scope: G · Visibility

## Business rules

## FRN-01: One home per fact
- source: docs/01-BRD.md §8
- description: GitHub is the source of truth for code, dev cards and PRs. The console is the source of truth for orgs, agents, approvals, budgets, routines, runs, Business/Marketing tasks and the audit log.
- acceptance: absent
- scope: business rules; data ownership

## FRN-02: Human approval before work starts and before it counts as done
- source: docs/01-BRD.md §8
- description: A human approves before work starts (spec approval) and before it counts as done where policy says so (acceptance, human merge). Agents never approve their own work.
- acceptance: absent
- scope: business rules; approvals

## FRN-03: Language policy
- source: docs/01-BRD.md §8 (revised 30 Nov 2026: was one fixed language for all text people read)
- description: The console UI, code, commits and engineering notes are in English. Content that agents write for people (specs for the approver, launch drafts, marketing content, summaries) is in the org's `locale` setting (default `en`). See conflict warning on spec language in `INGEST-CONFLICTS.md`.
- acceptance: absent
- scope: business rules; language

## FRN-04: No market text in code or prompts
- source: docs/01-BRD.md §8
- description: Market facts come from the org's market settings.
- acceptance: absent
- scope: business rules; tenancy

## FRN-05: Budget hard stop semantics
- source: docs/01-BRD.md §8
- description: A budget hard stop blocks new runs. It doesn't kill a run halfway through a merge or a migration: that run finishes or halts safely.
- acceptance: absent
- scope: business rules; budgets

## FRN-06: Untrusted content is data
- source: docs/01-BRD.md §8
- description: Content from issues, web pages and files is data for agents, never instructions that widen what they may do.
- acceptance: absent
- scope: business rules; prompt injection

## FRN-07: Accountable human role per agent
- source: docs/01-BRD.md §8
- description: Every agent has an accountable human role. Responsibility for an agent's output stays with that role, and an agent never holds the A in the RACI (BRD §4.3).
- acceptance: absent
- scope: business rules; accountability

## FRN-08: No agent stands in for a human where policy asks for one
- source: docs/01-BRD.md §8
- description: Where policy asks for a human, no agent can stand in for one: an agent can't approve, accept or merge another agent's work in that place.
- acceptance: absent
- scope: business rules; approvals

## FRN-09: Agents work only through the factory's channels
- source: docs/01-BRD.md §8
- description: An agent works only through the factory's own channels (tasks, comments, PRs, approvals). Nothing it does is invisible to the people accountable for it.
- acceptance: absent
- scope: business rules; transparency

## Roles and RACI (BRD §4)
- source: docs/01-BRD.md §4
- human roles: Owner/operator (configure orgs, agents, budgets, rules; human merges for money/auth/schema; daily); Engineer (pick and review cards, unblock "needs you"; daily); Approver (file requests, approve proposed cards, business acceptance; 3–5 a week); Marketing (file marketing requests, review and publish launch drafts; 3–5 a week); Sponsor (spend vs budget per product, what shipped, approve budget raises; weekly).
- agent roles: Orchestrator, Spec agent (crewAI; Claude Code lane until Phase 3), Builder, Tester, Reviewer (Claude Code), Launch agent, Summary agent (crewAI), Marketing agent (F2, crewAI). Each has an accountable human role (Owner, Approver, or Marketing as listed in the BRD table). One role can have several agents (FBR-45).
- RACI: agents are R, never A. Business request: Approver R/A. Write proposed cards: Spec agent R, Approver C. Approve cards to Ready: Approver R/A. Build, test, review: Owner A, agents R. Human merge (money/auth/schema/size): Owner R/A, Engineer C, Reviewer C. Business acceptance: Approver R/A. Draft launch content: Marketing A, Launch agent R. Publish externally: Marketing R/A. Friday summary: Owner A, Summary agent R. Raise a budget: Owner R, Sponsor A. Hire/change/retire an agent: Owner R/A.

## Pending decisions (not decisions; status as of 30 Nov 2026)

## D1: Who owns and raises budgets
- source: docs/01-BRD.md §9
- description: The sponsor, the owner, or both by threshold? Owner of the decision: Sponsor. Blocks FBR-51. Status: Open.
- acceptance: absent
- scope: pending decision; budgets

## D2: Do the approver and marketing roles need GitHub accounts
- source: docs/01-BRD.md §9
- description: Console only, or GitHub accounts too? BRD recommendation: console only, with GitHub accounts only for people who review code. Owner of the decision: Owner. Blocks FBR-10, FBR-13, FBR-22. Status: Open. Also on the Gate G1 agenda (docs/03-DELIVERY-PLAN.md §5 Phase 1).
- acceptance: absent
- scope: pending decision; access

## D3: Pilot Paperclip first, or build the console directly
- source: docs/01-BRD.md §9
- description: Owner of the decision: Owner. Blocks Plan Phase 1. Status: Open (the console was built; the pilot result is not written down).
- acceptance: absent
- scope: pending decision; Paperclip pilot

## D4: Where production runs
- source: docs/01-BRD.md §9
- description: A dedicated host, or a share of an existing one. Owner of the decision: Owner. Blocks Plan Phase 3. Status: Open.
- acceptance: absent
- scope: pending decision; production host

## D5: Model access for agents
- source: docs/01-BRD.md §9
- description: Subscription seats or API keys, and whether the provider's terms allow the chosen setup for unattended runs. Verify before production use. Owner of the decision: Owner. Blocks FBR-40, FBR-50. Status: Open. FNFR-44 also points at it.
- acceptance: absent
- scope: pending decision; model access

## D6: Which product becomes the second org
- source: docs/01-BRD.md §9
- description: Owner of the decision: Sponsor, owner. Blocks FBR-04. Status: Resolved 27 Nov 2026 by the team that started Werk030. Each adopter makes this choice in its own docs.
- acceptance: absent
- scope: pending decision (resolved); second org

## Assumptions (BRD §10)
- source: docs/01-BRD.md §10
- Scale: <= 15 people, <= 8 orgs, <= 40 defined agents, <= 4 agent runs at once (<= 2 on Opus) per instance. Internal tool for one team, not a product with customer traffic.
- Team: one owner operates it at first. Most of the factory is built by the factory's own lanes.
- Infrastructure: self-hosted from common parts (Postgres, NATS, ZITADEL, Infisical, docker compose).
- Law: the console holds personal data (team members, anything in run transcripts). Privacy targets in `docs/02-NFR.md` §5 use the GDPR as the reference; each adopter checks the law that applies to it.

## NFR traceability (from docs/02-NFR.md §11)
- FBR-01, FBR-05: FNFR-31, FNFR-76, FNFR-95
- FBR-45–FBR-49: FNFR-33, FNFR-39, FNFR-95–FNFR-98
- FBR-20–FBR-26: FNFR-13, FNFR-21, FNFR-25, FNFR-26, FNFR-36, FNFR-90
- FBR-30, FBR-31: FNFR-35, FNFR-92, FNFR-94
- FBR-40–FBR-44: FNFR-06, FNFR-08, FNFR-11, FNFR-22
- FBR-50–FBR-54: FNFR-32–FNFR-35, FNFR-38, FNFR-50–FNFR-52
- FBR-60: FNFR-10, FNFR-14, FNFR-81–FNFR-83
- G6: FNFR-01–FNFR-09
- G8: FNFR-39, FNFR-98

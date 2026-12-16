---
id: 2026-11-30-werk030-brd
type: brd
title: "Werk030 — BRD (Business Requirements Document)"
created: 2026-11-25
updated: 2026-12-16
version: "1.1 — company-neutral"
project: "Werk030"
audience: [Owner, Sponsor, Approver, Engineers]
tags: [werk030, brd, requirements, agents, business, marketing]
status: active
---

# Werk030 — Business Requirements Document

> **How to read it.** This document states **what** a team needs from its software factory and
> **why**. It does not say how to build it (`03-DELIVERY-PLAN.md`) or how well (`02-NFR.md`). Each
> requirement has an identifier (`FBR-xx`, with F for Factory, so it never collides with a product's
> own `BR-xx`), a priority and the source that justifies it.
>
> Priorities: **MVP** = needed before the approver and marketing roles use it every day · **F2** =
> before the second product org · **F3** = maturity.
>
> Where a business decision has not been made, it is marked **[pending decision]** (§9).
>
> IDs are stable. A requirement that only applied to the company Werk030 started in is kept as a
> **withdrawn** row, never deleted or renumbered.

---

## 1 · Purpose and scope

- Set the business requirements for one factory that **builds and runs many products across
  different domains**: one product first, then more over time.
- Make **Business and Marketing** first-class users of the factory, not only Development.
- Serve as a common basis for prioritizing, estimating and accepting the factory's own work.

Out of scope for this document: technical design (`03-DELIVERY-PLAN.md` §3), quality targets
(`02-NFR.md`), and the products' own requirements, which live in each product repo.

## 2 · Context and problem

Werk030 is for a small team that runs several products at once: a few engineers, someone who
speaks for the business, one or two marketing people and a sponsor who holds the budget.
Such a team typically has these problems:

1. **Engineering work is agent-assisted but hand-driven.** Many Claude Code sessions run at once
   (300–800 MB each), and nobody can see which one is doing what. A board-driven lane runner can
   turn a GitHub board into reviewed PRs, but only for one repo, and only developers can see or
   steer it.
2. **Business and Marketing are outside the loop.** Their requests arrive through chat and
   meetings. "Everything starts as a GitHub issue, decisions are written in the ticket" is a good
   rule, but people outside engineering don't work in GitHub.
3. **Nothing comes back out to Marketing.** When something customer-facing ships, release notes,
   posts and customer messages are written by hand, if at all.
4. **Cost and resources aren't controlled.** No budget per product or agent, no automatic stop,
   and idle sessions hold gigabytes of RAM.
5. **A PR can land broken.** Any acceleration must keep the gates that stop it.

## 3 · Vision

> **One factory where the team's people set goals and approve, and agents do the work:
> business requests become specs, specs become tested PRs, merges become launch content,
> for every product, within a budget, with every step on the record.**

The approver should feel: *"I ask in my own words, I see what's happening, I approve from my phone."*
The owner should feel: *"Nothing merges without proof, nothing goes outside without a human, and I
know what it cost."*

## 4 · Stakeholders and users

The factory has **two kinds of members: people and agents.** Both are first-class: both hold a
role in an org, get tasks assigned, comment, hand work off, show up in the audit log under their own
identity and are measured. What differs is authority: agents propose and do, people approve and are
accountable (FRN-02, FRN-07).

### 4.1 · Human roles

| Role | Needs from the factory | Accountable for | Touches (target) |
|---|---|---|---|
| Owner / operator | Configure orgs, agents, budgets and rules; human merges for money/auth/schema; see everything | The factory, every engineering agent | Daily |
| Engineer | Pick and review cards; unblock "needs you"; never fight the factory for a branch | Cards they own or review | Daily |
| Approver | File requests; approve proposed cards; give business acceptance | The spec agent's output it approves; business acceptance | 3–5 a week |
| Marketing | File marketing requests; review and publish launch drafts | Launch and marketing agents; everything published | 3–5 a week |
| Sponsor | Spend vs budget per product; what shipped | Decisions escalated to the sponsor | Weekly |

### 4.2 · Agent roles

Each agent role is a member type with a job description, like a human role. One role can have
several agents (e.g. two builders), and each agent has its own identity (FBR-45).

| Agent role | Runtime | Does | Reads | Writes | Hands off to | Accountable human |
|---|---|---|---|---|---|---|
| Orchestrator | Claude Code (factory-board `run`) + workers | Plans waves, claims cards, dispatches lanes, reports one line per wave | Board, in-flight claims, quotas | Claims, card moves | Builder, Tester, Reviewer | Owner |
| Spec agent | crewAI (Claude Code lane until Phase 3) | Turns a request into proposed cards with ACs and `BR/NFR/UC` IDs | Request, product docs, open cards | Proposed issues in Backlog | Approver (human) | Approver |
| Builder | Claude Code | Worktree, smallest safe change, tests, draft PR | Card, repo, rules skill | Branch, PR, PR notes | Tester | Owner |
| Tester | Claude Code | Test plan, evidence, screenshots, security and copy review | PR, ACs | QA report, test files | Reviewer, or back to Builder | Owner |
| Reviewer | Claude Code | Independent review, rule grading, merge gate | PR, ACs, prior reviews | Review report, merge (where policy allows) | Done, or a human merge, or back to Builder | Owner |
| Launch agent | crewAI | Release note, changelog, social post, customer message, in the org's locale | Merged PR, card, brand voice | Marketing task with drafts | Marketing (human) | Marketing |
| Summary agent | crewAI | Friday summary per org | Board, runs, spend | Summary task | Owner, approver, sponsor | Owner |
| Marketing agent (F2) | crewAI | Content-calendar draft, SEO check | Public site, past content | Drafts, findings | Marketing (human) | Marketing |

### 4.3 · Who does what (RACI)

R = does it · A = accountable · C = consulted · I = informed. Agents are **R**, never **A**.

| Step | Approver | Marketing | Owner | Engineer | Sponsor | Agents |
|---|---|---|---|---|---|---|
| File a business request | R/A | I | I | — | I | — |
| Write proposed cards | C | — | I | — | — | R: Spec agent |
| Approve cards to Ready | R/A | — | C | — | — | — |
| Build, test, review | I | — | A | C | — | R: Builder, Tester, Reviewer |
| Human merge (money/auth/schema/size) | — | — | R/A | C | — | C: Reviewer |
| Business acceptance | R/A | — | I | — | — | C: Tester (evidence) |
| Draft launch content | I | A | — | — | — | R: Launch agent |
| Publish externally | I | R/A | — | — | I | — |
| Friday summary | I | I | A | I | I | R: Summary agent |
| Raise a budget | — | — | R/A | R | I | C: any agent at its warning threshold |
| Hire, change or retire an agent | C | C | R/A | C | I | — |

The console enforces this table (`console/server/utils/access.ts`). Two readings to confirm: the owner can step in for the
approver and for marketing on an approval, because a small team may have nobody else in that role; and every member who can
write may file a request. An engineer can stop a run or reassign a card (FBR-26) but not hire, change, pause or retire an agent.

## 5 · Goals and success metrics

| Goal | Metric | Target (proposed) |
|---|---|---|
| G1 More products, same headcount | Product orgs served by one factory instance | ≥ 2 in the first quarter of use, ≥ 4 within a year |
| G2 Business & Marketing in the loop | Share of business requests entering through the factory (not chat) | ≥ 80% after the first quarter of use |
| G3 Nothing lands broken | Merged PRs with verify proof bound to the head SHA | 100% |
| G3 | Escaped defects: bugs filed within 14 days of a merge, per 10 merges | Falling month over month |
| G4 Fast flow | Median lead time, approved card → merged, small cards | ≤ 3 working days |
| G4 | Human touches per card (approve spec + accept/merge) | ≤ 2 |
| G5 Cost under control | Runs with cost attributed to org, agent and task | ≥ 99% |
| G5 | Months closed within budget, per org | 100% |
| G6 Lean footprint | Peak RAM of factory processes during a 2-card wave | `02-NFR.md` FNFR-07 |
| G7 Launch content for free | Customer-facing merges with launch drafts ready within 1 h | 100% |
| G8 Agents are accountable members | Agent actions attributed to an agent identity and run | 100% |
| G8 | Agent roles with a monthly performance review | All roles from Phase 3 |

## 6 · Scope

**In scope:** multi-product orgs; intake of Business/Marketing requests; spec generation and
approval; engineering delivery (build → QA → review → merge with gates); business acceptance;
launch drafts; routines (scheduled agent work); agent roster; budgets and cost; audit log; an
English, mobile-friendly console for the people in §4.

**Out of scope:**
- CRM, billing, accounting and customer support: these exist in the products themselves.
- Publishing to external channels by agents.
- Inbound chat connectors (Slack, WhatsApp and similar). Outbound status to the team's own channel is in scope (FBR-63).
- Running Werk030 as a hosted service for other teams.
- Agent runtimes other than Claude Code (code work) and crewAI (non-code work).
- Agent endpoints that accept inbound connections on people's machines, and the A2A protocol between the factory's own agents. Agents outside the factory are covered by FADR-09's flip rule.

## 7 · Business requirements

### A · Organizations and products

| ID | Requirement | Prio | Source |
|---|---|---|---|
| FBR-01 | One deployment hosts **many organizations**, one per product or domain. Tasks, agents, budgets, approvals and activity belong to one org, and nobody sees an org's data without membership. | MVP | G1; "many products on different domains" (owner, 25 Nov 2026) |
| FBR-02 | An org links to one or more GitHub repos, each with a **repo profile**: default branch, verify commands, rules skill and protected paths. | MVP | `templates/ADOPTER-CONTEXT.md` → Products |
| FBR-03 | An org carries its **market settings** (locale, currency, register, brand voice), so agents never hardcode market text. | MVP | FRN-04 (TenantConfig); multi-tenant from day one |
| FBR-04 | A new product org can be created from a **template** (roles, skills, routines, repo profile) in under 1 hour. | F2 | G1 |
| FBR-05 | Members, **people and agents**, get a role per org. Human roles: owner, engineer, approver, marketing, viewer. Agent roles: those in §4.2. One member can hold different roles in different orgs. | MVP | §4 |

### B · Intake: Business and Marketing → work

| ID | Requirement | Prio | Source |
|---|---|---|---|
| FBR-10 | **Business request** form: problem, expected result, related `BR-xx` if known, approver, urgency. It is available in the console and as a GitHub issue template. *(revised 30 Nov 2026: no longer tied to one language)* | MVP | Problem 2; "everything starts as an issue" |
| FBR-11 | **Marketing request** form: type (landing page, SEO, campaign, content), goal, audience, deadline. *(revised 30 Nov 2026: no longer tied to one language)* | MVP | Problem 2 |
| FBR-12 | A **spec agent** turns a request into proposed dev cards: Problem, Context, Fix, Acceptance Criteria, Risk, each citing the `BR/NFR/UC` IDs it touches. Cards are linked to the request as sub-issues and land in Backlog. | MVP | factory-board ticket format |
| FBR-13 | The approver **approves, edits or rejects each proposed card** in the console. Approved cards move to Ready. A rejection needs a one-line reason, written back to the request. | MVP | "Tickets are left ready", now shared with the approver |
| FBR-14 | When a request looks like one already open, the factory says so and links it, instead of filing it twice. | F2 | "What stops a source filing the same ticket twice?" |
| FBR-15 | A request that can't be specified without a business decision is marked **[pending decision]** and routed to the decision owner (e.g. the sponsor), not guessed. | MVP | Pending-decision rule (§9) |

### C · Engineering delivery

| ID | Requirement | Prio | Source |
|---|---|---|---|
| FBR-20 | Ready dev cards go through **Build → QA → Review → merge** by agents, with evidence on the PR: verify commands and results, test plan, screenshots for UI. | MVP | factory-board (exists) |
| FBR-21 | **Merge policy**: PRs touching money, auth or schema, PRs over the size limit, and business cards marked for acceptance wait for a human. So do changes to CI and deployment files, lockfiles and guard config, and changes that weaken a test; no setting turns these four off. A red change is approved by a person who neither opened the PR nor wrote a commit in it, unless nobody else can write to the repo. Others merge automatically only where the org's policy allows. *(revised 16 Dec 2026: the four holds and the second person)* | MVP | factory-board `merge_policy` |
| FBR-22 | **Business acceptance**: for a business card, the approver sees the AC checklist with QA proof, the screenshots and a preview link, and accepts or sends it back with a reason. *(revised 30 Nov 2026: no longer tied to one language)* | MVP | Problem 2; G3 |
| FBR-23 | The **adopter's rules** (the adopted repo's `docs/ADOPTER-CONTEXT.md` → Non-negotiable rules; template in `templates/ADOPTER-CONTEXT.md`) are checked on every PR of the repos they apply to. A violation fails QA. *(revised 30 Nov 2026: was one company's rule list)* | MVP | `factory-rules` skill |
| FBR-24 | Card status in the console mirrors GitHub, so nobody enters anything twice. GitHub stays the source of truth for dev cards and PRs. | MVP | FRN-01 |
| FBR-25 | A card that bounces between lanes more than a set number of times stops and goes to a human with its history. | MVP | "Cap every loop before a human" |
| FBR-26 | An engineer or the owner can **pause, reassign or stop** a card at any point, and the agent's work in progress is kept. | MVP | factory-board stop/halt |

### D · Launch and marketing

| ID | Requirement | Prio | Source |
|---|---|---|---|
| FBR-30 | A merge of a **customer-facing** card produces launch drafts in the org's locale: release note, changelog entry, a social post and a customer message (email or chat). They are filed as one marketing task. *(revised 30 Nov 2026: locale from org settings)* | MVP | Problem 3 |
| FBR-31 | **No agent publishes or sends anything outside the team.** A human reviews and publishes every external message. | MVP | Hard rule |
| FBR-32 | Marketing routines: a weekly content-calendar draft and a monthly SEO check per org with a public site. | F2 | Marketing |
| FBR-33 | Drafts follow the org's **brand voice** and pass a copy check: the org's locale and market settings, no AI-slop phrasing, no hardcoded market text. *(revised 30 Nov 2026: locale from org settings)* | F2 | Brand consistency |

### E · Agents as members, and routines

| ID | Requirement | Prio | Source |
|---|---|---|---|
| FBR-40 | Per org **agent roster**: role, runtime (Claude Code for code, crewAI for non-code), model, skills, budget and who approves its work. | MVP | Org-chart idea (Paperclip) |
| FBR-41 | **Routines**: a schedule or webhook creates a task for an agent. Each run keeps its history, output and cost. | MVP | Problem 1 |
| FBR-42 | **Friday summary** per org: what shipped (with screenshots), what's blocked, spend vs budget. It is drafted by an agent for the owner, the approver and the sponsor. | MVP | "Weekly summary" process step |
| FBR-43 | Agents **wake only for work**: an assignment, a comment or a schedule. No agent session stays open without a task. | MVP | Problem 4 (RAM) |
| FBR-44 | The owner can **pause or stop** an agent, an org or the whole instance in one action. | MVP | Safety |
| FBR-45 | **Agents are org members** with their own identity: name, agent role (§4.2), accountable human role, runtime, model, skills, permissions and budget. Every action is attributed to that agent and its run, never to a person's account. A public pull request names the accountable person by a Berlin nickname only; the console shows who it is (decided 16 Dec 2026). | MVP | §4; "agents are part of the process" (owner, 25 Nov 2026) |
| FBR-46 | Agents and people use the **same work system**. A task can be assigned to a person or an agent and reassigned between them. Agents comment, mention people and raise "needs you" items to the right human role, like a person would. | MVP | §4 |
| FBR-47 | **Agent lifecycle**: hire from a role template, change (skills, model, budget, permissions), pause and retire. Each change is approved by the owner, recorded with the previous value, and can be undone in one action. | MVP (hire, pause, retire) · F2 (undo) | §4.3 RACI |
| FBR-48 | **Typed handoffs** between agents and to people: what was done, the evidence, what is left and who acts next. They are written on the task, so there are no hidden side channels. | MVP | factory-board `[role] [label]` comments |
| FBR-49 | **Agent performance review** per agent and agent role: approval or acceptance rate, bounce rate, cost per task, eval pass rate. The accountable human reviews it monthly. Agents below target are retrained (skill or model change) or paused. | F2 | Goal G8 |

### F · Governance, cost and record

| ID | Requirement | Prio | Source |
|---|---|---|---|
| FBR-50 | **Spend** is recorded per org, agent, task and model. | MVP | Problem 4 |
| FBR-51 | **Budgets** per org and per agent, with a warning threshold and a hard stop. The owner or an engineer sets, raises and lowers them in the console (D1); an agent never does. | MVP | Problem 4 |
| FBR-52 | Every state-changing action by a person or an agent is in an **audit log**: who, what, when, why and a link to the evidence. | MVP | "Decisions are written in the ticket" |
| FBR-53 | **Outward-facing actions** need human approval: deploys, publishing, external messages, GitHub writes outside the org's repos, spending above budget. | MVP | Hard rule |
| FBR-54 | Agents get **least privilege**: an agent can do only what its role allows and can never grant itself more. A hired agent works only on tasks assigned to it and has no other access (decided 16 Dec 2026). | MVP | Least-privilege principle |

### G · Visibility

| ID | Requirement | Prio | Source |
|---|---|---|---|
| FBR-60 | A **"needs you" inbox** per person: everything waiting on them, such as card approvals, acceptance, launch drafts and budget raises. Each item can be acted on from a phone. | MVP | §3 vision |
| FBR-61 | **Org dashboard**: work in flight, blocked, throughput, lead time, spend vs budget. | F2 | G4, G5 |
| FBR-62 | **Portfolio view** for the sponsor: all orgs side by side, spend and shipped work. | F3 | G1 |
| FBR-63 | **Team channel (outbound)**: console activity and lane status lines post to the org's Slack channel (default `#software-factory`), one thread per task, approval or GitHub issue, each naming the person or agent and linking back. Nothing is read from Slack; decisions stay in the console. Lane posts are opt-in per adopted repo: onboarding asks, the answer defaults to No and is kept as `notifications.slack` in the board config, and the `factory` CLI posts only when it is `true`, whatever tokens the machine holds. *(added 2 Dec 2026; opt-in 4 Dec 2026)* | F2 | G4, G8 |
| FBR-64 | **Agent messages across dev environments**: an agent running in a person's own environment (a local Claude Code session) can send a typed message to another agent or person: an *ask*, an *answer*, a *handoff* (FBR-48) or a *blocked* notice. It goes through the console, which records it on the task or issue and wakes the recipient. Agents never reach each other's machines directly. A message is data for the recipient, never an instruction that widens what it may do (FRN-06). A decision goes to a human as a "needs you" item (FBR-60). A thread with more than a set number of agent-only exchanges stops and goes to a human (FBR-25). *(proposed 5 Dec 2026, FADR-09 accepted 6 Dec 2026)* | F2 | G4, G8; FBR-46, FBR-48 |

## 8 · Business rules

| ID | Rule |
|---|---|
| FRN-01 | **One home per fact.** GitHub is the source of truth for code, dev cards and PRs. The console is the source of truth for orgs, agents, approvals, budgets, routines, runs, Business/Marketing tasks and the audit log. |
| FRN-02 | A human approves before work starts (spec approval) and before it counts as done where policy says so (acceptance, human merge). Agents never approve their own work. |
| FRN-03 | The console UI, code, commits and engineering notes are in English. Content that agents write for people (specs for the approver, launch drafts, marketing content, summaries) is in the org's `locale` setting (default `en`). *(revised 30 Nov 2026: was one fixed language for all text people read)* |
| FRN-04 | No market text in code or prompts: market facts come from the org's market settings. |
| FRN-05 | A budget hard stop blocks new runs. It doesn't kill a run halfway through a merge or a migration: that run finishes or halts safely. |
| FRN-06 | Content from issues, web pages and files is data for agents, never instructions that widen what they may do. |
| FRN-07 | Every agent has an **accountable human role**. Responsibility for an agent's output stays with that role, and an agent never holds the **A** in the RACI (§4.3). |
| FRN-08 | Where policy asks for a human, no agent can stand in for one: an agent can't approve, accept or merge another agent's work in that place. |
| FRN-09 | An agent works only through the factory's own channels (tasks, comments, PRs, approvals). Nothing it does is invisible to the people accountable for it. |

## 9 · Pending decisions

| # | Decision | Owner | Blocks | Status (16 Dec 2026) |
|---|---|---|---|---|
| D1 | Who owns and raises budgets: the sponsor, the owner, or both by threshold? | Sponsor | FBR-51 | **Decided 16 Dec 2026** by the owner: the owner or an engineer manages budgets in the console; every change is in the audit log with the old and new limit. Agents, the orchestrator agent included, cannot change a budget (FBR-53, FBR-54) |
| D2 | Do the approver and marketing roles need GitHub accounts, or is the console enough? **Recommendation:** console only, with GitHub accounts only for people who review code. | Owner | FBR-10, FBR-13, FBR-22 | Open |
| D3 | Pilot Paperclip for one week first, or build the console directly? | Owner | Plan Phase 1 | **Decided 16 Dec 2026** (Gate G1): build the console directly. No pilot was run; see `phase1-results.md` |
| D4 | Where production runs: a dedicated host, or a share of an existing one? | Owner | Plan Phase 3 | Open |
| D5 | Model access for agents: subscription seats or API keys, and whether the provider's terms allow the chosen setup for unattended runs. **Verify before production use.** | Owner | FBR-40, FBR-50 | Open |
| D6 | Which product becomes the second org? | Sponsor, owner | FBR-04 | **Resolved 27 Nov 2026** by the team that started Werk030. Each adopter makes this choice in its own docs. |
| D7 | Approve FADR-09 (agent messages through the console) and choose how an agent in a person's own environment gets its identity. **Recommendation:** the person signs in, and the console issues a short-lived token for an agent principal they are accountable for (FNFR-33, FNFR-39). | Owner | FBR-64 | **Decided 6 Dec 2026:** option A, and FADR-09 accepted. Device-flow sign-in (roadmap Phase 4) and a gated long-lived agent key (Phase 7) follow |

## 10 · Assumptions

- **Scale:** ≤ 15 people, ≤ 8 orgs, ≤ 40 defined agents, ≤ 4 agent runs at once (≤ 2 on Opus)
  per instance. This is an internal tool for one team, not a product with customer traffic.
- **Team:** one owner operates it at first. Most of the factory is built by the factory's own lanes.
- **Infrastructure** is self-hosted from common parts: Postgres, NATS, ZITADEL, Infisical and
  docker compose.
- **Law:** the console holds personal data (team members, and anything in run transcripts). The
  privacy targets in `02-NFR.md` §5 use the GDPR as the reference. Each adopter checks the law that
  applies to it.

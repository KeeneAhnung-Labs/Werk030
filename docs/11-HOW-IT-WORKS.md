# Werk030 · How it works today

**Describes:** `main` as of 18 December 2026 (`c561044`) · **Read with:** [`RENAME-PLAN.md`](RENAME-PLAN.md) §8 (known gaps)

This page shows what the code does, not what is planned. The plan is [`03-DELIVERY-PLAN.md`](03-DELIVERY-PLAN.md).
How to try each feature is in [`runbook/using-werk030.md`](runbook/using-werk030.md).

The offline and integration tests cover these flows. **None of them has run yet against real GitHub with a real
model**, and nothing is deployed.

## 1 · The pieces

```mermaid
flowchart LR
  people["People<br/>owner · engineer · approver<br/>marketing · viewer"]
  subgraph factory["Werk030"]
    web["Console server<br/>Nuxt 4 / Nitro :3000"]
    workers["Workers<br/>queue · routines · sync"]
    crews["Crews service<br/>FastAPI + crewAI :8001"]
    pg[("Postgres<br/>orgs · agents · tasks · runs<br/>approvals · budgets · audit log")]
    nats(("NATS"))
  end
  box["One container per build run<br/>claude -p"]
  gh["GitHub<br/>issues · pull requests · code"]
  model["Model API"]
  out["Email · Slack<br/>(outbound only)"]

  people -->|browser| web
  web --> pg
  workers --> pg
  web -->|wake| nats --> workers
  web <-->|issues, labels, comments| gh
  gh -->|webhook| web
  workers -->|clone, draft PR, poll| gh
  workers -->|signed HTTP| crews
  workers -->|start, stop| box
  box --> model
  crews --> model
  web --> out
  workers --> out
```

**One home per fact.** GitHub owns code, dev cards and pull requests. Postgres owns orgs, agents, approvals,
budgets, runs and the audit log. The console's `cards` table is a mirror of GitHub.

**Agents are principals.** People and agents share one table (`principals.kind = human | agent`). Every hired agent
has an accountable person.

## 2 · Two ways work gets done

| | Console runs | Board lanes |
|---|---|---|
| Started by | A person presses **Start** (or a routine, a request, a merge) | `/factory-board run` in an adopted repository |
| Runs as | A container the workers start, with a closed network | A coding agent session on the machine, in a git worktree |
| Writes to GitHub as | The factory's GitHub App | The machine's own `gh` login |
| Produces | A **draft** PR | A PR that is built, tested, reviewed and merged by the merge gate |
| Merges | A person | The merge gate, or a person when policy says so |
| Budgets and audit log | Yes (crew runs cost 0, see §12) | No |

The two share GitHub, not a queue. A card approved in the console gets the `ready` label, but the label does **not**
move it on a GitHub project board, so the lanes do not see the approval yet.

## 3 · A business request, end to end

```mermaid
sequenceDiagram
  autonumber
  actor R as Requester
  actor A as Approver
  participant C as Console
  participant W as Workers
  participant S as Spec crew
  participant G as GitHub

  R->>C: New business request
  C->>G: Create issue (dept:business)
  C->>W: Queue a run for the spec agent
  W->>S: Signed call with the request text
  S-->>W: Cards, or a question
  alt the request is unclear or needs a business decision
    W->>G: Comment with the question
    W->>A: Question in the inbox (a business decision goes to the owner)
  end
  W->>G: One sub-issue per card
  W->>A: One approval per card
  A->>C: Approve (optionally edited) or reject
  C->>G: Label ready, or close with the reason
```

- An issue filed **on GitHub** with `dept:business` or `dept:marketing` starts the spec agent too, only when its author
  is an owner, member or collaborator of the repository and the repository was already linked.
- Nobody can start a proposed card before a person approves it.
- If GitHub refuses a change, nothing is decided in the console either.

## 4 · A run

A run is one attempt by one agent at one task.

```mermaid
stateDiagram-v2
  [*] --> queued: Start · routine · request · answer
  queued --> running: claim (all admission checks pass)
  queued --> queued: waiting (reason shown on the run)
  queued --> cancelled: task given to someone else
  running --> done
  running --> failed
  running --> cancelled: a person presses Stop
  running --> queued: worker silent for 60 s (3 attempts)
  done --> [*]
  failed --> [*]
  cancelled --> [*]
```

A queued run starts only when **all** of these hold. They are checked under one database lock, so two workers cannot
both pass a limit.

| Check | Limit |
|---|---|
| The task is assigned to this agent | Otherwise the run is cancelled |
| Runs running at once | 4 |
| `opus` runs at once | 2 |
| Agent not paused | |
| Org and agent budgets (daily or monthly) | Stop at 100 %, warning at the budget's threshold (80 % by default) |

Workers wake on a NATS nudge and also poll every 30 s. A run over 75 minutes is failed.

## 5 · Inside a build run

Build, QA and review agents run in a throwaway container. Spec, launch, marketing and summary agents do not (§6).

```mermaid
flowchart LR
  subgraph host["Worker machine"]
    w["Worker"]
    clone["Clone of the card's repo<br/>factory/run-xxxxxxxx"]
    gitdir["Git directory<br/>(outside the work folder)"]
  end
  subgraph net["Per-run network, no route out"]
    agent["Agent container<br/>no capabilities · 1 h limit"]
    proxy["Proxy<br/>HTTPS to named hosts only"]
  end
  w -->|read-only token| clone
  clone -->|mounted read-write| agent
  gitdir -->|mounted read-only| agent
  agent --> proxy
  proxy -->|model host + AGENT_ALLOWED_HOSTS| internet(("Internet"))
  w -->|write token, after the agent exited| pr["Draft pull request"]
```

1. The worker clones the repository with a read-only token and reads the issue's text from GitHub.
2. The issue text, task notes and messages go into the prompt as fenced **data**: the fence has a random code the text
   cannot guess.
3. The agent edits files. It holds no token that can write to GitHub.
4. The worker commits, refuses to publish if a model credential is in the change, pushes and opens a draft PR. The PR
   names the accountable person by a factory nickname, lists the card's acceptance criteria unticked and is marked
   "Lane: not classified — treat as red".
5. Unpublished changes are kept on the worker's disk; otherwise the folder is removed.

A successful build run marks its task `done` although the draft PR still waits for a person.

## 6 · Crew runs

```mermaid
flowchart LR
  w["Workers"] -->|"HTTP /run, HMAC over time, run id,<br/>subject and task"| c["Crews service"]
  c --> spec["spec: cards or a question"]
  c --> launch["launch: four drafts"]
  c --> mkt["marketing: content calendar or SEO check"]
  c --> sum["summary: text for the Friday figures"]
```

A signed message is accepted once, within 300 seconds, for the crew it was signed for. Text from outside is fenced
in the crews too. A crew never publishes: its answer goes to a person.

When that text asks a crew for something else (publish, approve, push), the spec, launch and summary crews
report it in `outside_request`. The approval page and the Friday summary show it as a warning, and the email says
there is one without quoting it.

## 7 · Messages between agents (FBR-64, early)

```mermaid
sequenceDiagram
  participant A as Agent A (local session)
  participant C as Console
  participant H as Accountable person
  participant W as Workers
  participant B as Agent B (factory run)

  A->>C: factory messages send (ask · answer · blocked)
  Note over C: role check, rate limit, one thread per task,<br/>at most 6 agent-to-agent messages, then a person
  alt addressed to a person, or nobody on the task holds the role
    C->>H: Question in the inbox
    H->>C: Answer
    C->>W: New run for the agent that asked
  else addressed to an agent
    C-->>C: Stored, unread
    W->>B: In the next run on that task, fenced as data
    W->>C: Marked read only if the run finished
  end
```

A message never starts a run by itself. Design and status: [FADR-09](adr/FADR-09-agent-messaging.md);
setup: [`runbook/agent-messages.md`](runbook/agent-messages.md).

## 8 · Who decides what

| Approval | Created when | Who may decide |
|---|---|---|
| Proposed card | The spec agent files a card | Approver, owner |
| Business acceptance | A `needs:acceptance` delivery is ready | Approver, owner |
| Launch drafts | A `release:customer-facing` PR is merged | Marketing, owner |
| Agent question | An agent needs an answer | The person it was sent to |
| Merge gate | Only when created by hand through the API | Owner |

Only the person an approval is assigned to can decide it, only once, and nobody decides an approval they asked for. Every
decision is in the audit log, which the database refuses to change.

Who may **write** where is one table, `console/server/utils/access.ts`, taken from the RACI in
[`01-BRD.md`](01-BRD.md) §4.3. A route that is not listed refuses everyone. Outsiders get a 404.

## 9 · Delivery, acceptance and launch

```mermaid
flowchart TD
  pr["Pull request that closes or refs a card"] --> acc{"Card labelled<br/>needs:acceptance?"}
  acc -->|yes, and marked ready or every criterion ticked| ask["Approver: criteria, proof,<br/>screenshots, preview link"]
  ask -->|accept| done["Task done · comment on the PR"]
  ask -->|send back with a reason| again["Task reopened · reason goes<br/>to the next run"]
  pr --> merged{"Merged with<br/>release:customer-facing?"}
  merged -->|yes| draft["Launch agent writes release note,<br/>changelog, social post, customer message"]
  draft --> rev["Marketing: approve · send back · reject"]
  rev -->|approve| copy["A person copies and publishes.<br/>Nothing is published for them"]
```

The merge gate does not read the acceptance answer. A pull request from a fork never reaches an approver.

## 10 · GitHub sync, routines, Friday summary

```mermaid
flowchart LR
  hook["Webhook<br/>signed, 500 on failure"] --> ingest
  poll["Poll<br/>each repo, every 10 min at most"] --> ingest
  ingest["ingest()"] --> mirror["Mirror the card"]
  ingest --> spec["Start the spec agent"]
  ingest --> accept["Ask for acceptance"]
  ingest --> launch["Start the launch review"]
  cron["Routines<br/>checked every minute"] --> task["Task + queued run"]
  task --> friday["Friday summary: shipped, blocked,<br/>spend against budget"]
  friday --> mail["Mail to owner, approver, viewers<br/>+ /orgs/slug/summary"]
```

Both sync paths run the same code, so the same news twice does nothing twice. The summary's figures come from the
database and GitHub; the agent only writes the text.

Routine types: `cron`, `friday-summary`, `marketing-content`, `marketing-seo`, `webhook` (no timer).

## 11 · The board lanes and the merge gate

```mermaid
flowchart LR
  ready["Ready"] --> build["Build<br/>draft PR"] --> qa["QA<br/>proof per criterion"] --> review["Review"] --> gate{"Merge gate"}
  gate -->|0| doneb["Done"]
  gate -->|"7 a person must approve"| blocked["Blocked"]
  gate -->|"8 a person must do something"| blocked
  gate -->|"2 stale · 5 conflicts"| build
  gate -->|"6 head moved"| review
```

What the gate does, in order: takes a lock, checks the PR is open and still at the reviewed commit, classifies the
change, asks a person where policy says so, merges the base into a scratch copy and runs the verify commands, runs
migrations for allowed environments, verifies again if the base moved, then squash-merges exactly that commit.

| A person must merge when | Set by |
|---|---|
| Money, auth or destructive schema changes | `merge_policy.always_human` (configurable) |
| CI, containers or infrastructure; lock files; agent guard settings; weaker or deleted tests | Fixed in the gate |
| More changed lines than `auto_max_lines` | Board config |
| `merge_policy.default` is `human`, or the host is not Claude Code and nothing turns auto-merge on | Board config |

A person approves by commenting `done` on the pinned request. A risky change needs `done` from someone who is not
behind the PR, unless nobody else can write. A failing verify command is run twice before it counts, and then run on
the base alone: if the base fails too, the card is blocked for a person (8) instead of blaming the PR.

In an adopted repository `guard-outward` refuses `gh pr merge`, approving, releasing and publishing in **every** Claude
Code session, the person's own too. `FACTORY_ALLOW_OUTWARD=1` turns it off. The gate itself is not affected.

Other exits: 3 closed, 4 lock or base still moving, 9 verify config, 64 unreadable input, 79 halt.

## 12 · What protects what

| Threat | What stops it | What does not |
|---|---|---|
| Hostile text in an issue or message | Fencing as data; the run holds no write token; draft PR only | Not tried against a real model |
| An agent reaching the network (console runs) | Closed network, HTTPS to named hosts | A listed host can receive anything in the repository |
| An agent reading secrets or deleting files (lanes) | Guard hooks | Hooks fail open on their own errors; a script can hide a command |
| An agent merging, approving or publishing (Claude Code lanes) | The `guard-outward` hook refuses the plain commands; branch rules on GitHub, where set | A script can hide a command; Codex and OpenCode lanes run no hooks |
| A cross-org read | Every `/api/orgs/:slug` route checks membership; a failed check refuses | |
| A lost or forged webhook | Signature check; poll as backstop | |
| A changed audit log | Database trigger | A table owner can drop the trigger |
| Overspending | Budgets checked before a run starts | Crew runs record 0; a lost attempt's spend is not recorded |

## 13 · Not working yet

The full list is [`RENAME-PLAN.md`](RENAME-PLAN.md) §8. The ones that change how you use it:

- Never run against real GitHub with a real model; no production deploy.
- Crew runs cost 0, so they do not count against a budget.
- No lane writes the `Preview:` line; console QA runs do not tick criteria.
- The `ready` label does not move a card on a GitHub project board.
- An agent in a run container cannot ask a question in the middle of a run.
- Scoring is never called; OPA policies are never evaluated.

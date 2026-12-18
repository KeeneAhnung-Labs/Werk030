---
id: 2026-12-05-fadr-09-agent-messaging
type: adr
title: "FADR-09 — Agent messages go through the console, not agent to agent"
created: 2026-12-05
revised: 2026-12-06
status: accepted
deciders: [Owner]
requirement: FBR-64
decision: D7 (decided 2026-12-06)
---

# FADR-09 — Agent messages go through the console, not agent to agent

**Status:** accepted 6 Dec 2026 (proposed 5 Dec 2026, revised 6 Dec 2026 after review). The owner
approved it with D7 (BRD §9), option A for identity. Values marked *(default)* are starting points the owner can change.

## Implementation status (7 Dec 2026)

**Not done.** The merged spike code (PR #9) is a development-only path: an agent can send a message and a
local agent can pull it. It is red-lane and has had no second-person review. How to run it:
[`../runbook/agent-messages.md`](../runbook/agent-messages.md).

Checked on 7 Dec 2026: console messaging tests (33), CLI tests (8 Rust, 8 shell scenarios), and, at
`c49427d`, a walkthrough of mint, login, send, pull and loop cap against the built console. Not checked:
the GitHub comment against GitHub, and the hooks inside a live session (last done in spike 003).

| Design item | Status |
|---|---|
| §1 Send route: kinds, limits, retry with `clientMessageId` | Built |
| §1 `taskId` or issue reference | `taskId` or `threadId` only |
| §1 Address a principal, or a role with the human fallback | Built |
| §1 Reply to whoever sent a message | Built: unread messages carry the sender's id; reply to `{principalId}` in the same thread |
| §1 Handoff route calls the same send function | Not built. Checked 18 Dec 2026: the handoff route accepts only a signed-in person (agent tokens work only on `/messages`), so no agent sends a handoff yet and there is no agent sender to call it with |
| §1 Send permission in the FNFR-95 matrix | Partial: a constant allows all six agent roles, and since 16 Dec 2026 only for a task the agent is assigned to or has run, or a thread it was asked in. A refusal is logged, but the accountable human is not told |
| §2 Message and activity rows in one transaction | Built. The activity row has no text, so Slack shows the event without it |
| §2 Issue comment with mentions neutralised | Built, unit-tested only |
| §3.1 Wake row for console-dispatched agents, NATS nudge | Nudge published (IDs only). No wake row, and nothing subscribes |
| §3.2 Browser push with a recipient check | Not built |
| §3.3 Unread messages in the next run's context | Built. A person's answer through the task notes (16 Dec 2026). Since 18 Dec 2026 also what other agents wrote to the agent about that task: at most 20, oldest first, in their own fenced section of the prompt (or the crew's text), marked read only after a run that finished as done, so a failed run's messages come again. A message does not start a run: it waits for the next run a person starts or an answer resumes (§3.1) |
| §3.4 Local pull through session hooks | Built, opt-in. Links are not printed, and `install.sh` does not add the hooks |
| §3.4 Pull step in workflow-backend lanes | Not built |
| §3.5 Receipts, at-least-once delivery | Built |
| §4 Messages marked as data; FNFR-35 red-team case | Marking built. Repeatable fixture since 16 Dec 2026 (`tests/fixtures/injection.json`); the one real-model sample was by hand |
| §4 A decision goes to a human | Partial: only an `ask` to a person, or a role nobody on the task holds. An `answer` or `blocked` to a person makes no inbox item. Since 16 Dec 2026 the person writes an answer on the approval page. It goes back into the thread, and a hired agent that still has the task gets a new run with it |
| §4 Loop cap | Partial: fixed at 6, not a setting. The page shows the last 10 messages of the thread, and an answer opens it again with a fresh count (16 Dec 2026) |
| §4 Rate limit | Built, counted per console process |
| §4 Org checks | Built. The agent path fails closed (503, never `{_degraded: true}`) |
| §5 `factory login` with a short-lived token | Built: token pasted by hand, no UI to mint it, signed with `RUN_TOKEN_SECRET` unless `AGENT_TOKEN_SECRET` is set |
| §5 An agent principal per person to sign in as | No route or screen creates one (SQL only) |
| §5 A local session is a run with a `run_id` | Not built: the token carries a `sessionId` |
| §6 A2A gateway | Not built, by design (see "Flip if") |

Remaining work is placed in roadmap phases 3, 4, 5 and 7 (`.planning/ROADMAP.md`). Gaps with no phase yet
are listed in `.planning/FBR-64-DEVELOPMENT-PLAN.md`.

## Context

People run agents in their own environments: a local Claude Code session per developer, each in
its own worktree. Today those agents coordinate only through GitHub issues, PR comments and the
typed handoff (`console/server/api/orgs/[slug]/tasks/[id]/handoff.post.ts`, FBR-48). An agent can't
ask another agent a question or tell it that it's blocked, and nobody wakes the agent that should
act next.

We looked at the **A2A protocol** (v1.0, Linux Foundation, Apache 2.0; see
`docs/research/2026-11-30-external-research.md` §1). In A2A, each agent is an HTTP endpoint that
publishes an *Agent Card* and accepts *Tasks* and *Messages* from other agents.

What already exists:

- **Postgres is the queue and NATS only nudges** (FADR-03). Queued runs are claimed with
  `SELECT … FOR UPDATE SKIP LOCKED`. The design merges repeated wake requests for the same agent
  and task into one, but the code doesn't do that yet. The `activity` table is append-only
  (FNFR-38).
- **Every state change is attributed** to a principal and a run (FBR-45, FNFR-39) and shows up in
  the audit log (FBR-52).
- **Content is data, never instructions** (FRN-06, FNFR-35). Agents never approve (FRN-02).
- **Slack is outbound only** (FBR-63). Each new `activity` row already posts to the issue's thread.
- **NATS is internal**: it is reached by the console, workers and crews, never by laptops.
- **`handoff.post.ts` is today's only handoff path.** It validates the four fields, sets the task to
  `done`, writes a `task.handoff` activity row and posts the GitHub comment. A failed comment is not
  fatal: the handoff stays recorded in the database.

## Decision

An agent in a person's environment sends messages **to the console over HTTPS**, and receives them
**from the console**. Agents never connect to each other, and nothing on a person's machine accepts
inbound connections.

### 1. Send

`POST /api/orgs/{slug}/messages`, authenticated with the agent principal's short-lived token (see
section 5). The body has:

| Field | Rule |
|---|---|
| `kind` | `ask`, `answer` or `blocked` |
| `to` | A principal id, or an agent role |
| `taskId` or issue reference | Must belong to the caller's org |
| `threadId` | Omit to start a thread. If given, it must be a thread of the same org and task |
| `text` | At most 4,000 characters *(default)* |
| `links` | At most 5, `https` only *(default)*. The console stores them and never fetches them |
| `clientMessageId` | Makes a retry idempotent |

**Handoffs keep their own route.** A `handoff` is sent through `handoff.post.ts`, with its four
required fields (FBR-48, FNFR-96) and its status change to `done`. After recording the handoff, that
route calls the same internal send function with `to` = the next actor role, so the recipient is
woken the same way. There is one handoff path, not two. FBR-64 still lists a handoff as a message
type: it is one for the recipient, but it isn't a second way to send one.

**Addressing.**

- A `to` that is a principal goes to that principal.
- A `to` that is an agent role goes to **one** principal: the agent of that role assigned to the
  task. If none is assigned, the message becomes a "needs you" item for the sending agent's
  accountable human (FBR-60). Tasks have no accountable human of their own, so the sender's is used.
  There is no fan-out and no claiming.
- An agent may message principals in its own org only. Sending is a row in the role-by-action matrix
  of FNFR-95: a role that isn't allowed to send is refused and logged, and its accountable human is
  told.

### 2. Record

The console checks the role permission (FNFR-95), then in one transaction writes a message row and
one `activity` row (`action: agent.message`). When the task has a GitHub issue, it posts a
`[role] [kind]` comment like the handoff endpoint does. Slack picks the activity row up through the
existing worker.

- Message text in the GitHub comment has `@` mentions neutralised (wrapped in backticks), so a
  message can't ping people or teams.
- A failed GitHub comment is not fatal. The message stays recorded, as with handoffs.

### 3. Wake and deliver

1. **Postgres first.** For a console-dispatched agent the console creates a wake row. A wake row
   already pending for that agent and task absorbs it. Then the console publishes
   `factory.agent.msg.{orgId}.{principalId}` on NATS with IDs only. The 30 s poll covers a lost nudge
   (FADR-03).
2. **Browsers** get the nudge through the existing WebSocket path. The WebSocket handler must check
   that the caller is the recipient principal, or a member of the org for org-wide views. It skips
   the HTTP middleware, so it has to do this itself.
3. **A run in progress** doesn't receive the message mid-run. The worker puts unread messages in the
   context of the next run, so FBR-43 holds: no session stays open to wait.
4. **A local agent** pulls its unread messages over HTTPS with `factory messages pull`. This is not
   the "needs you" inbox of FBR-60 (`/me/inbox`), which is for people. Where it runs:
   - **Interactive sessions:** a Claude Code `SessionStart` hook (matcher `startup|resume`) and a
     `UserPromptSubmit` hook, each with an explicit timeout. Their output reaches the model as
     `additionalContext`, capped at 10,000 characters. A failed or slow pull adds nothing and never
     blocks the prompt.
   - **Workflow-backend lanes:** these run as subagents, so `SessionStart` doesn't fire for them. The
     pull is a step in the lane preamble instead.
   - The pulled text states facts and marks each message as data from another agent. It never
     phrases a message as a command.
5. **Read state.** `activity` is append-only, so read state lives in a separate receipt table: one
   row per message and recipient, set when the recipient acknowledges the pull. Delivery is
   at-least-once: a message not acknowledged is delivered again.

### 4. Guard

- A received message is data (FRN-06, FNFR-35). It can't widen the recipient's permissions or
  trigger an outward action. The red-team fixture of FNFR-35 gets a case where a message body
  asks the recipient to publish or push to `main`.
- An `ask` that needs a decision becomes a "needs you" item for the sending agent's accountable
  human (FBR-60), not an agent reply. This needs one new approval kind.
- **Loop cap.** The same rule as FBR-25, applied to a thread: a thread with more than a set number
  of agent-only exchanges stops. It has its own setting *(default 6)*. FNFR-25's cap of 3 counts
  card bounces between lanes, which is a different thing. When the thread cap trips, the thread is
  marked stopped, later messages in it get `409`, and a "needs you" item with the thread history
  goes to the accountable human of the agent whose message tripped it.
- **Rate limit.** At most 30 messages a minute per principal *(default)*. Over that, the console
  returns `429` and writes an `activity` row.
- Org checks come from the existing org middleware. IDs in the body (`to`, `taskId`, `threadId`) are
  checked against the org (AGENTS.md rule 5).

### 5. Identity of local agents (D7, decided: option A)

Today a run gets a run token only when the console dispatches it (FNFR-33). A local session has no
run, so it has no token and no `run_id` for FNFR-39. Decided:

- The person runs `factory login`. The console issues a **short-lived token** for an agent principal
  that person is accountable for. Lifetime is a console setting *(default 1 h)*, renewed by
  signing in again. The token never carries a person's own rights (FNFR-39: no agent uses a
  person's token).
- A local session is a **run** with `source = local`. The console creates the run record when the
  token is issued, and the token carries its `run_id`. Every message and activity row then names the
  agent and the run, as FNFR-39 and FBR-45 require.
- The session picks its agent principal by lane (agent role), set in the lane script. One person can
  hold several agent principals; the token is for one of them.
- **Decided 6 Dec 2026 (D7): option A.** Spikes 001 and 003 showed it works end to end. The spike code
  is merged (PR #9) as a starting point, not as production code: it is marked with `shortcut:` comments
  and each slice is rebuilt in its roadmap phase. It did not build the run record: their tokens carry a `sessionId`,
  not a `run_id`. That needs one principal per agent (RENAME-PLAN §8.1.3) and a `source` on runs,
  so it is Phase 3 work.
- **Two follow-ups are on the roadmap (`.planning/ROADMAP.md`):**
  - **Option C, device-flow sign-in (Phase 4).** `factory login` shows a code, the person approves
    it in the browser, and the console issues the same token as option A. Only the sign-in changes,
    not the identity model. Before Phase 4 starts, check that ZITADEL supports the device
    authorization grant. ZITADEL's help article on agent identity (19 Dec 2025, a vendor help page,
    not API reference) doesn't mention that grant, so support is still unverified. It does describe
    token exchange (RFC 8693), where a person's token is traded for a narrower one. Phase 4 should
    weigh that against a console-issued token.
  - **Option B, a long-lived key per agent (Phase 7, gated).** For an agent that runs with no person
    present, such as a scheduled session. It breaks the short-lived, person-present rule above, so it
    needs its own decision in `docs/` first (scope limited to the messages route, stored hashed,
    rotated, revocable at once, every use audited). No requirement ID covers it yet. The same ZITADEL
    article names a **Service User with a private key JWT** (short-lived, self-rotating tokens) as its
    pattern for an agent with no person present, and advises against long-lived personal access tokens
    in production. Evaluate that before building a key of our own.

### 6. Shape and A2A

The payload is designed so a gateway can map it later. The mapping below uses the names of the
[A2A v1.0.0 specification](https://a2a-protocol.org/latest/specification/) (§4.1). It is not a
promise of a migration-free path.

| This model | A2A v1.0 |
|---|---|
| `threadId` | `contextId` |
| message id | `messageId` |
| `text` | `Part` with `text` |
| `links` | `Part` with `url` |
| Sender and recipient | No Message field. `role` (`ROLE_USER` / `ROLE_AGENT`) gives the direction of the call, not who sent it: our gateway calling out sends `ROLE_USER`. The recipient is the endpoint called (Agent Card interface and `tenant`) |
| `kind`, sender, factory task id | `metadata` under a declared extension URI (`…/ext/agent-message/v1`), enabled per request with the `A2A-Extensions` header |
| `ask` | The task moves to `TASK_STATE_INPUT_REQUIRED` |
| `answer` | A new Message with the same `taskId` and `contextId` |
| `blocked` | `TASK_STATE_INPUT_REQUIRED` while it waits on someone; `TASK_STATE_FAILED` or `TASK_STATE_REJECTED` if final |
| `handoff` (via its own route) | `TASK_STATE_COMPLETED`, with the evidence as an Artifact of `url` parts |

A factory task is not an A2A task. A2A's server always generates `taskId`, so the factory task id
stays in metadata and links go through `referenceTaskIds`. A gateway would create an A2A task per
thread when it is built. Names written from pre-1.0 docs (`input-required`, `role: agent`,
`kind` on parts) are wrong for v1.0.

## Options considered

| Option | Why not chosen |
|---|---|
| **A2A endpoint per dev environment** | It opens inbound ports, NAT traversal and auth on every laptop. It gives each agent an address that anyone who reaches it can instruct. It also bypasses the audit log and the console's role checks. |
| **Agents subscribe to NATS directly** | It exposes the internal bus outside the host, and needs per-agent NATS credentials and subject ACLs. HTTPS plus the existing auth is smaller. |
| **Slack as the channel** | It reads from Slack, which FBR-63 and BRD §6 rule out. A Slack message would become an instruction path with no role check. |
| **Issue comments only (today)** | No one is woken, there's no ask/answer threading, and tasks that have no GitHub issue are left out. |
| **An MCP tool in the console for send and receive** | It is a client surface, not a transport. The `factory` CLI comes first because lane scripts and hooks already call it. An MCP tool can wrap the same route later without changing this decision. |

**Re-checked 18 December 2026** against a proposal to adopt A2A now and to let agents exchange latent
(model-internal vector) messages instead of text:

| Proposal | Decision | Why |
|---|---|---|
| A2A server and client now | Not yet; the "Flip if" rule below still holds | No outside agent needs to talk to the factory. A gateway adds an inbound surface and a second authentication path |
| Latent messages between agents | Rejected | A person could not read, audit or approve them; the data fences and guard hooks work on text; hosted model APIs do not expose the internals it needs |
| More NATS delivery (JetStream) | Not yet | The "Flip if" rule names when |

## Consequences

- **No new technology.** It uses Postgres, NATS, the console API and the `activity` → Slack worker
  that already exist. No row is needed in `08-TECHNOLOGY-REGISTER.md`.
- **New schema, small:** a message table, a receipt table, one approval kind for an `ask` that needs
  a decision, and a `source` on runs. Migrations are generated with drizzle-kit (FADR-08).
- **New surface:** one route, one internal send function shared with `handoff.post.ts`, one
  `factory messages pull` command, one NATS subject and a recipient check in the WebSocket handler.
  `06-ARCHITECTURE.md` lists the subject, which has no consumer yet.
- **Local agents get an identity of their own** (section 5). Until the Phase 3 and 4 slices are built,
  local agents can't send messages in production; the merged spike code only proves the path.
- **Delivery is pull for local agents**, so a message waits until the recipient's next
  `factory messages pull`. That is acceptable for the scale in BRD §10 (≤ 40 agents, ≤ 4 concurrent
  runs).
- **Tests to add:** the FNFR-95 matrix row for sending; the FNFR-35 message injection case; loop
  cap, rate limit and cross-org `threadId` cases; a retry with the same `clientMessageId`.

## Flip if

- **An agent outside the factory** (a client's or partner's agent, or a runtime other than Claude
  Code or crewAI) needs to talk to factory agents. Then add **one A2A gateway in the console** that
  publishes an Agent Card per agent role and maps A2A Tasks and Messages onto this model. It is
  still never an endpoint on a person's machine.
- **More than 50 messages a minute**, or a pull delay that blocks lanes. Then deliver through
  JetStream durable consumers through the console (the FADR-03 flip).

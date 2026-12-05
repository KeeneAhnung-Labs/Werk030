---
id: 2026-12-05-fadr-09-agent-messaging
type: adr
title: "FADR-09 — Agent messages go through the console, not agent to agent"
created: 2026-12-05
status: proposed
deciders: [Owner]
requirement: FBR-64
pending_decision: D7
---

# FADR-09 — Agent messages go through the console, not agent to agent

**Status:** proposed (5 Dec 2026). Needs the owner's approval (BRD §9, D7).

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

- **Postgres is the queue and NATS only nudges** (FADR-03). The `activity` table is append-only
  (FNFR-38).
- **Every state change is attributed** to a principal and a run (FBR-45, FNFR-39) and shows up in
  the audit log (FBR-52).
- **Content is data, never instructions** (FRN-06, FNFR-35). Agents never approve (FRN-02).
- **Slack is outbound only** (FBR-63). Each new `activity` row already posts to the issue's thread.
- **NATS is internal**: it is reached by the console, workers and crews, never by laptops.

## Decision

An agent in a person's environment sends messages **to the console over HTTPS**, and receives them
**from the console**. Agents never connect to each other, and nothing on a person's machine accepts
inbound connections.

1. **Send.** `POST /api/orgs/{slug}/messages`, authenticated with the agent principal's
   short-lived token (D7). The body has `kind` (`ask` | `answer` | `handoff` | `blocked`), `to` (a
   principal or an agent role), `taskId` or issue reference, `threadId`, `text` and `links`.
   `handoff` keeps today's four required fields (FBR-48, FNFR-96).
2. **Record.** The console checks role permissions (FNFR-95), writes one `activity` row
   (`action: agent.message`) and, when the task has a GitHub issue, posts the same
   `[role] [kind]` comment that the handoff endpoint posts today. Slack picks the row up through
   the existing worker. Nothing new is needed there.
3. **Wake.** The console publishes `factory.agent.msg.{orgId}.{principalId}` on NATS with IDs only
   (FADR-03). Browsers get it through the existing WebSocket path, and console-dispatched runs
   through the worker. A local agent pulls its unread messages over HTTPS (a `factory inbox`
   command, run by the lane script or a session hook). This keeps FBR-43: no session stays open to
   wait for messages.
4. **Guard.**
   - A received message is data. It can't widen the recipient's permissions or trigger an outward
     action (FNFR-35).
   - An `ask` that needs a decision becomes a "needs you" item for the accountable human (FBR-60),
     not an agent reply.
   - A thread with more than N agent-only exchanges (default 6) stops and goes to a human, as
     bouncing cards do (FBR-25).
5. **Shape.** The payload follows A2A's data model, so a gateway can map it later without a
   migration: `threadId` maps to A2A `contextId` and `kind` maps to the Message role and parts. The
   task states map as follows: `blocked` → `input-required` and `handoff` → `completed`.

## Options considered

| Option | Why not chosen |
|---|---|
| **A2A endpoint per dev environment** | It opens inbound ports, NAT traversal and auth on every laptop. It gives each agent an address that anyone who reaches it can instruct. It also bypasses the audit log and the console's role checks. |
| **Agents subscribe to NATS directly** | It exposes the internal bus outside the host, and needs per-agent NATS credentials and subject ACLs. HTTPS plus the existing auth is smaller. |
| **Slack as the channel** | It reads from Slack, which FBR-63 and BRD §6 rule out. A Slack message would become an instruction path with no role check. |
| **Issue comments only (today)** | No one is woken, there's no ask/answer threading, and tasks that have no GitHub issue are left out. |

## Consequences

- **No new technology.** It uses Postgres, NATS, the console API and the `activity` → Slack worker
  that already exist. No row is needed in `08-TECHNOLOGY-REGISTER.md`.
- **One new route, one `factory inbox` command and one NATS subject.** `06-ARCHITECTURE.md` gets
  the subject row once this is built, not before.
- **Local agents need an identity of their own** (D7): today runs get a run token only when the
  console dispatches them (FNFR-33). Until D7 is decided, local agents can't send messages.
- **Delivery is pull for local agents**, so a message waits until the recipient's next
  `factory inbox`. That is acceptable for the scale in BRD §10 (≤ 40 agents, ≤ 4 concurrent runs).

## Flip if

- **An agent outside the factory** (a client's or partner's agent, or a runtime other than Claude
  Code or crewAI) needs to talk to factory agents. Then add **one A2A gateway in the console** that
  publishes an Agent Card per agent role and maps A2A Tasks and Messages onto this model. It is
  still never an endpoint on a person's machine.
- **More than 50 messages a minute**, or a pull delay that blocks lanes. Then deliver through
  JetStream durable consumers through the console (the FADR-03 flip).

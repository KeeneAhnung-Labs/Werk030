---
spike: 004
name: role-addressing-needs-you
type: standard
validates: "Given `to` = an agent role, when T's assignee has that role, then it is delivered to the assignee; otherwise an agent-ask item reaches the sending agent's accountable human"
verdict: VALIDATED
related: [002]
tags: [console, fbr-60]
---

# Spike 004: Role addressing and the needs-you item

## What This Validates

- **Given** agent principal P sends a message with `to: {role: 'qa'}` on task T,
- **when** T's `assigneeId` is an agent with `agentRole = 'qa'`,
- **then** the message goes to that principal only: one message row, one receipt, no fan-out.
- **Otherwise** (no assignee, or the assignee has another role) the console creates an
  `approval_requests` row of kind `agent-ask`, assigned to P's accountable human
  (`principals.accountableHumanId`), and the item shows in that person's `/api/me/inbox`.

Edge cases:

| Case | Expected |
|---|---|
| P's `accountableHumanId` is empty | 422 with a clear error; no message is recorded |
| P's accountable human isn't a member of the org | 422 |
| `to` is a role that doesn't exist | 422 |
| `kind: 'ask'` needing a decision, to a person | An `agent-ask` item for that person |
| Two messages to the same role on one task | Two receipts for the same assignee; two items only if there is no assignee |
| The inbox lists the item | `kindLabel` reads sensibly (for example "Agent question") |

## Research

- **Tasks have one assignee and no accountable human** (`tasks.assigneeId`, `schema.ts`). FADR-09
  therefore routes the unassigned case to the **sending agent's** accountable human.
- **`principals.accountableHumanId`** is a bare uuid with no foreign key (`schema.ts:22`). The spike
  validates it against `memberships` instead.
- **The approval kind list** is repeated in three places and all of them need `agent-ask`: the
  `approval_requests.kind` enum in `schema.ts`, `approvals/index.post.ts:8` and `KIND_LABELS` in
  `server/api/me/inbox.get.ts`. The decide endpoints and the UI are production work (Phase 5).
- **Agents live in two tables** (`agents` and `principals`, RENAME-PLAN §8.1.3). The spike creates
  its test agents as `principals` rows only and doesn't touch the roster.
- **Role list:** `principals.agentRole` has 6 values (`schema.ts:21`). `AGENT_MESSAGE_SEND_ROLES` is
  the constant that seeds the FNFR-95 matrix row for "send message".

## How to Run

```bash
cd console && bun test tests/agent-messages.test.ts
```

```bash
cd console && bun run build && bun test tests/integration/agent-messages.test.ts
```

## What to Expect

The tests assert exact rows in `agent_messages`, `agent_message_receipts` and `approval_requests`,
and that the inbox response contains the new item for the right person only.

## Investigation Trail

- A role address resolves to the task's assignee only if that assignee holds the role; otherwise to
  the sender's accountable human with an `agent-ask` item. One recipient, never a fan-out.
- A sender with no accountable human has nobody to fall back to, so the send is 422 and nothing
  is recorded.
- A removed agent (spike 001) is also refused as a sender (404), so role routing cannot be used by
  an agent that left the org.

## Results

**VALIDATED** at `e1578d5`. Asserted: role goes to the assignee holding it, with no approval row;
no matching assignee gives the sender's accountable person an `agent-ask` item in `/api/me/inbox`
labelled "Agent question" and nobody else sees it; no accountable person is 422 with no row
recorded; an `ask` to a person creates an item, an `answer` to a person is only recorded.

**Not exercised:** an accountable human who is not a member of the org (the lookup requires
membership; no test), and the decide endpoints and inbox UI, which are Phase 5 work.
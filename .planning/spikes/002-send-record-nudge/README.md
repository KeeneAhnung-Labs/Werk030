---
spike: 002
name: send-record-nudge
type: standard
validates: "Given P and Q in one org, when P sends an ask to Q on task T, then message, receipt and activity rows are written in one transaction, followed by a neutralised GitHub comment and an IDs-only NATS nudge, with idempotent retries, a cross-org refusal, a 429 and a 409 at the loop cap"
verdict: PENDING
related: [001, 003, 004]
tags: [console, nats, schema]
---

# Spike 002: Send, record, nudge

## What This Validates

- **Given** agent principals P and Q in org A, a task T in A and a token for P (spike 001),
- **when** P sends `POST /api/orgs/{A}/messages` with
  `{kind: 'ask', to: Q, taskId: T, text, links, clientMessageId}`,
- **then:**
  - one transaction writes one `agent_messages` row, one `agent_message_receipts` row for Q and one
    `activity` row (`action: agent.message`, `targetType: 'task'`, `actorId: P`)
  - if T's card has a GitHub issue, a `[role] [ask]` comment follows, with every `@mention` wrapped
    in backticks
  - a NATS message on `factory.agent.msg.{A}.{Q}` carries IDs only (no text)

Edge cases:

| Case | Expected |
|---|---|
| Same `clientMessageId` sent twice | One row; the second call returns the first message |
| `threadId` from a thread of org B, or of another task | 404 |
| `to` is a principal of org B | 404 |
| `text` > 4,000 characters, > 5 links, or a non-`https` link | 422 |
| The 31st message from P within one minute | 429, plus an `activity` row |
| The 7th agent-only exchange in a thread | 409; the thread is stopped; an `agent-ask` approval goes to P's accountable human with the thread history |
| A message to a stopped thread | 409 |
| GitHub API down | The message stays recorded; the comment failure is logged, not fatal |
| NATS down | The message stays recorded; Q still sees it on the next pull |

## Research

- **Schema.**
  - There are no message, receipt or thread tables today.
  - Migrations are hand-named (`0001…0009.sql`) with no drizzle-kit journal, so add
    `0010_agent_messages.sql` by hand and mirror it in `server/db/schema.ts`.
  - The integration helper applies every `.sql` file in sorted order
    (`tests/integration/helpers.ts`).
- **Reuse:**
  - the GitHub comment pattern of `handoff.post.ts` (`getInstallationToken`, non-fatal catch)
  - `useNats()` from nuxt-nats for publishing
- **New helpers:**
  - `neutraliseMentions()`, following the code-fence idea in `shared/attachments.ts:24`
  - an in-memory per-principal rate limiter. Shortcut: per process; move it to Postgres or NATS
    before multi-instance.
- **Slack:** `workers/slack.ts` posts every `activity` row. `formatActivity` doesn't render
  `detail.text`, so a message lands in the task's Slack thread without its text. Record whether that
  is wanted.
- **Loop cap:** its own setting, default 6 (FADR-09 §4). FNFR-25's cap of 3 counts card bounces,
  which is a different rule.

## How to Run

```bash
cd console && bun test tests/agent-messages.test.ts
```

```bash
cd console && bun run build && bun test tests/integration/agent-messages.test.ts
```

## What to Expect

Exact row counts per case. A test NATS subscriber receives `{messageId, threadId, taskId}` and no
`text`.

## Investigation Trail

_Empty until the spike runs._

## Results

_PENDING._

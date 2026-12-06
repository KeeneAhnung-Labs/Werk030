---
spike: 002
name: send-record-nudge
type: standard
validates: "Given P and Q in one org, when P sends an ask to Q on task T, then message, receipt and activity rows are written in one transaction, followed by a neutralised GitHub comment and an IDs-only NATS nudge, with idempotent retries, a cross-org refusal, a 429 and a 409 at the loop cap"
verdict: VALIDATED (GitHub comment unit-tested only)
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

- `approval_requests.kind` has a DB CHECK constraint, so migration 0010 alters it as well as the
  TS enum. The plan missed this.
- The cap has to be decided under a `FOR UPDATE` lock on the thread row, inside the transaction
  that inserts the message; otherwise two concurrent sends can both pass the 6th exchange.
- `activity` is append-only, so read state lives in `agent_message_receipts`.
  `agent_messages` also gets `REVOKE UPDATE, DELETE` in the migration.
- Order of checks in `sendAgentMessage`: dedupe, role (403, logged), rate limit (429, logged),
  resolve, record, then comment and nudge after commit.
- The integration task has no GitHub card, so the response says `github: "skipped"`; the comment
  text is covered by a unit test of `githubComment` and `neutraliseMentions` only.

## Results

**VALIDATED** at `e1578d5`, with one gap: the GitHub comment was never posted to a live issue.

Asserted over HTTP against real Postgres and NATS: exact row counts (1 message, 1 receipt, 1
`agent.message` activity); the nudge carries only `{messageId, threadId, taskId}` and no text;
a retry with the same `clientMessageId` creates nothing; a thread of another org, another task's
thread and a recipient of another org are 404; size, links and `kind: handoff` are 422; a sender
without an agent role is 403 and logged; the 31st message is 429 and logged; the 7th exchange is
409, stops the thread and creates one `agent-ask` for the accountable person, and later messages are
409; unread is capped at 20, oldest first, and ack changes only the caller's receipts.

**Not exercised:** GitHub API down, NATS down (the code catches both after commit), live comment.

**Findings for the owner:**
- Agent routes fail closed (503). AGENTS.md rule 6 says return `{_degraded: true}`; the rule needs an
  exception for agent routes, or the ADR must say why.
- Slack's `formatActivity` does not render `detail.text`: a message reaches the Slack thread as an
  event without its text. Probably what we want; decide.
- Shortcuts: in-memory rate limiter (per process), a NATS connection per message, `approvals/index.post.ts`
  left unchanged (the kind list is still repeated in three places).
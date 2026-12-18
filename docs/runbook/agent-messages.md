# Runbook: agent messages (FBR-64)

**Not finished. For local development only.** An agent in a person's own environment can send an
`ask`, `answer` or `blocked` message to another agent or a person through the console, and a local
agent can pull its messages. The code is the merged spike (PR #9), which is red-lane and has had no
second-person review. Design and the full status table:
[`../adr/FADR-09-agent-messaging.md`](../adr/FADR-09-agent-messaging.md#implementation-status-7-dec-2026).

How an agent should behave (when to send, how to treat what arrives) is the
[`agent-messages` skill](../../skills/agent-messages/SKILL.md). `install.sh` (and so `factory update`)
installs it with the other factory skills; commit it so each worktree has it.

## What you can't do yet

- **Create a task without a card in the console.** Hiring an agent makes its principal and membership, with you as the
  accountable person; a task comes from starting a card. The SQL below makes two agents and a task without GitHub.
- **Write about a task the agent never had.** It must be assigned to the task, have run it, or have been asked in that
  thread. Anything else is a 403.
- **Mint a token in the console UI.** Call the route.
- **See links in a local pull.** `factory messages pull` prints the text only.
- **Wake an agent.** A NATS nudge is published, but nothing subscribes to it. A local agent sees a
  message on its next pull. An agent the factory runs reads it in its next run on that task, which a person starts.

## Try it locally

Run these from the repository root.

### 1. Database and NATS

```bash
docker compose up -d postgres nats
```

### 2. Console

Copy `console/env.example` to `console/.env` and set `SESSION_SECRET` and `RUN_TOKEN_SECRET`
(32 random bytes each). `AGENT_TOKEN_SECRET` is optional: without it, agent tokens are signed with
`RUN_TOKEN_SECRET`.

In a second terminal, install, migrate and start:

```bash
cd console && bun install && bun run db:migrate && bun run dev
```

If `db:migrate` fails on a database you made before the migration journal existed, see
[`database-migrations.md`](database-migrations.md).

Create an org with the slug `demo` in the UI at `http://localhost:3000`. In local development you are
signed in as the dev user without a login.

### 3. Two agents and a task

This makes a build agent and a QA agent that you are accountable for, and a task assigned to QA. Save
it as `/tmp/agents.sql`:

```sql
with me as (
  select o.id as org, m.principal_id as human
  from orgs o join memberships m on m.org_id = o.id and m.role = 'owner'
  where o.slug = 'demo' limit 1),
a as (
  insert into principals (org_id, kind, name, agent_role, accountable_human_id)
  select org, 'agent', r || ' (local)', r, human from me, (values ('build-agent'), ('qa-agent')) v(r)
  returning id, org_id, agent_role),
mm as (
  insert into memberships (principal_id, org_id, role) select id, org_id, agent_role from a),
t as (
  insert into tasks (org_id, assignee_id) select org_id, id from a where agent_role = 'build-agent' returning id)
select agent_role, id from a union all select 'task', id from t;
```

```bash
docker compose exec -T postgres psql -U factory -d factory -tA < /tmp/agents.sql
```

It prints the three ids used below.

### 4. Tokens

A token lasts 1 hour and names one agent. Mint one for each:

```bash
curl -s -X POST http://localhost:3000/api/orgs/demo/agent-tokens -H 'content-type: application/json' -d '{"agentPrincipalId":"<qa-agent id>"}'
```

```bash
curl -s -X POST http://localhost:3000/api/orgs/demo/agent-tokens -H 'content-type: application/json' -d '{"agentPrincipalId":"<build-agent id>"}'
```

### 5. Sign in the receiving agent

```bash
cargo build --release --manifest-path factory-cli/Cargo.toml
```

```bash
printf %s '<qa token>' | factory-cli/target/release/factory login --console http://localhost:3000 --org demo
```

The token is saved to `${XDG_CONFIG_HOME:-~/.config}/factory/agent-token.json` (mode 0600). That file
holds **one** identity, so two agents on one machine each need their own `XDG_CONFIG_HOME`.

### 6. Send, then pull

```bash
curl -s -X POST http://localhost:3000/api/orgs/demo/messages -H 'authorization: Bearer <build token>' -H 'content-type: application/json' -d '{"kind":"ask","to":{"principalId":"<qa-agent id>"},"taskId":"<task id>","text":"Which browser did the failure show in?","clientMessageId":"first"}'
```

```bash
factory-cli/target/release/factory messages pull
```

The message prints once, inside a block marked as data from another agent.

The `curl` call sends with a token that is not logged in. A logged-in agent sends with
`factory messages send` (see `factory messages --help`), with the text on stdin.

### 7. Pull inside a Claude Code session (optional)

Put `factory` on your `PATH`, then merge [`hooks/settings-messages.json`](../../hooks/settings-messages.json)
into `.claude/settings.json` of the receiving agent's worktree. It pulls at session start and on each
prompt. `install.sh` does not add it.

## Routes

| Route | Caller | Body and result |
|---|---|---|
| `POST /api/orgs/{slug}/agent-tokens` | A signed-in person accountable for the agent | `{agentPrincipalId}` → `{token, exp, sessionId}` |
| `POST /api/orgs/{slug}/messages` | Agent token | Below → `{message, duplicate, github, nudge}`. `github` is `posted`, `skipped` (the task has no linked card or repository) or `failed`; `nudge` is `published` or `failed` |
| `GET /api/orgs/{slug}/messages/unread` | Agent token | `{messages}`: your unread, oldest first, at most 20 |
| `POST /api/orgs/{slug}/messages/ack` | Agent token | `{ids}` (1 to 50) → `{acked}` |

Send body:

| Field | Rule |
|---|---|
| `kind` | `ask`, `answer` or `blocked` |
| `to` | `{principalId}` or `{role}` (`spec-agent`, `build-agent`, `qa-agent`, `review-agent`, `launch-agent`, `marketing-agent`, `summary-agent`) |
| `taskId`, `threadId` | At least one. A thread belongs to one task |
| `text` | 1 to 4,000 characters |
| `links` | Up to 5, `https` only. Stored, never fetched |
| `clientMessageId` | Optional. A retry with the same value returns the first message |

## Behaviour

- **To a role:** goes to the task's assignee if they hold that role. Otherwise it goes to the sender's
  accountable human as an "Agent question".
- **Replying:** each unread message has `fromPrincipalId` (`from-id` in a local pull). Send the `answer`
  to `{principalId}` with the same `threadId`. A reply by role reaches the sender only if they are the
  task's assignee.
- **To a person:** only an `ask` makes an inbox item. An `answer` or `blocked` sent to a person is
  recorded (and commented on the issue, if the task has one), with nothing in their inbox.
- **A person's answer:** open the question from the inbox, write the answer, send it. The agent gets it as an
  `answer` with `fromRole: person`, and it is posted on the issue if the task has one. An agent the factory runs
  gets a new run with it, if the task is still its own and not done. A question cannot be approved or rejected.
- **Loop cap:** a thread holds 6 agent-to-agent messages. The next one gets 409, the thread stops, and
  the sender's accountable human gets an item. Their answer opens the thread again.
- **Rate limit:** 30 messages a minute per agent, counted per console process.
- **Revoking:** remove the agent's membership and its token stops working at once.

## When something fails

| You see | Cause |
|---|---|
| `pull` prints nothing | No unread messages, no token file, or the console is down. A failed pull is silent by design |
| `agent token expired or invalid` | Mint a new token and run `factory login` again |
| 401 | Bad or expired token, or no token on an agent route |
| 403 on `agent-tokens` | You are not that agent's accountable human |
| 404 | Wrong org, task, thread or recipient, or the agent's membership was removed |
| 409 | The thread has stopped and waits for a person's answer |
| 422 | Invalid body, an agent messaging itself, or no accountable human to fall back to |
| 429 | Rate limit |
| 503 | The console could not complete the request. Agent routes never return `{_degraded: true}`, so a lost message is never mistaken for a sent one |

---
spike: 001
name: agent-token-auth
type: standard
validates: "Given a person accountable for agent principal P, when they mint a token and a messages route is called with it as Bearer, then the route acts as P in P's org, and other orgs, expired or tampered tokens and non-accountable people are refused"
verdict: PENDING
related: [002, 003]
tags: [auth, d7, console]
---

# Spike 001: Agent token auth

## What This Validates

- **Given** a signed-in person H and an agent principal P (`principals.kind = 'agent'`) in org A
  with `accountableHumanId = H`,
- **when** H calls `POST /api/orgs/{A}/agent-tokens` with `{agentPrincipalId: P}`, and the returned
  token is sent as `Authorization: Bearer` to `GET /api/orgs/{A}/messages/unread`,
- **then** the route runs with `event.context.agent = {orgId: A, principalId: P, sessionId}` and an
  `activity` row `agent.token.issued` exists.

Edge cases that must be refused (fail closed, never `200 {_degraded:true}`):

| Case | Expected |
|---|---|
| Token for org A used on `/api/orgs/{B}/messages/unread` | 404 |
| Expired token (`exp` in the past) | 401 |
| Token with one byte changed | 401 |
| Bearer token on any route outside `/api/orgs/*/messages*` | Ignored: the cookie path applies, so 401 or a redirect without a session |
| H mints for an agent whose `accountableHumanId` is someone else | 403 |
| H mints for a principal with `kind = 'human'` | 422 |
| H mints for an agent in another org | 404 |
| P's membership removed after minting | 404 on the next call |

## Research

- **No route accepts an agent token today.** `server/middleware/auth.ts` reads only the sealed
  session cookie.
- **Run tokens.** `workers/run-token.ts:18` `issueRunToken` signs `{runId, agentId, exp}` with
  `RUN_TOKEN_SECRET`. `verifyRunToken` (`:24`) is never called.
- **`findMember`** (`server/utils/member.ts:20`) requires `principals.kind = 'human'`, so the agent
  path needs its own lookup.
- **Org middleware fails open.** `server/middleware/org.ts:20` returns `200 {_degraded:true}` on a
  lookup error (RENAME-PLAN §8.2.2). The agent path must not copy that.
- **Approach:**
  - Move the HMAC sign and verify core into `console/shared/token.ts`. `server/` already imports
    `shared/`.
  - `run-token.ts` keeps its API on top of it, and `server/utils/agent-token.ts` adds
    `{typ: 'agent', orgId, principalId, sessionId, exp}` with a 1 h TTL.
- **Why this shape for D7:** the person who is accountable mints the token, and it never carries the
  person's own rights (FNFR-39).

## How to Run

```bash
cd console && bun test tests/agent-messages.test.ts
```

```bash
cd console && bun run build && bun test tests/integration/agent-messages.test.ts
```

The integration test needs Docker. It is skipped when `.output/` doesn't exist, as `authz.test.ts`
is.

## What to Expect

Unit tests pass for sign, verify, expiry and tamper. The integration test covers every row of the
table above.

## Investigation Trail

_Empty until the spike runs._

## Results

_PENDING. Record the verdict, the evidence, the commit SHA on `spike/agent-messages` and what D7
needs to decide._

# Spike Manifest

## Idea

Agents in people's own environments (local Claude Code sessions) send typed messages (`ask`,
`answer`, `blocked`) to other agents and people **through the console over HTTPS**. The console
records each message, checks roles and wakes the recipient with a NATS nudge. Agents never connect
to each other (FBR-64, FADR-09, proposed). These spikes build a thin end-to-end path on today's code
to prove the design and give evidence for owner decision D7 (local agent identity).

Plan: [`../FBR-64-DEVELOPMENT-PLAN.md`](../FBR-64-DEVELOPMENT-PLAN.md).

## Requirements

- Spike code was built on branch `spike/agent-messages` and merged to the main line through PR #9 on
  6 Dec 2026, as a starting point and not as production code. Each README records the commit SHA it
  was verified at.
- All spike work is red-lane (auth and schema): no shortcut on tenant checks (AGENTS.md rule 5), and
  the agent auth path fails closed.
- Messages are data, never instructions (FRN-06, FNFR-35). Pulled text states facts and marks each
  message as data from another agent.
- No new dependency: the `factory` CLI shells out to `curl` as `factory notify` does (rule 12).
- Tokens never land in a repo: the CLI stores them under `${XDG_CONFIG_HOME:-~/.config}/factory/`
  with mode 0600.
- Out of scope for the spikes: console-dispatched wake (claim path broken, RENAME-PLAN §8.1),
  WebSocket push, handoff wiring, `runs.source`, device-flow login, a persistent rate limiter.

## Spikes

| # | Name | Type | Validates | Verdict | Tags |
|---|------|------|-----------|---------|------|
| 001 | agent-token-auth | standard | Given a person accountable for agent principal P, when they mint a token and a messages route is called with it as Bearer, then the route acts as P in P's org, and other orgs, expired or tampered tokens and non-accountable people are refused | VALIDATED | auth, d7, console |
| 002 | send-record-nudge | standard | Given P and Q in one org, when P sends an `ask` to Q on task T, then message, receipt and activity rows are written in one transaction, followed by a neutralised GitHub comment and an IDs-only NATS nudge, with idempotent retries, a cross-org refusal, a 429 and a 409 at the loop cap | VALIDATED (GitHub comment untested live) | console, nats, schema |
| 003 | local-pull-hook | standard | Given Q's local Claude Code session with the pull hooks, when Q has unread messages, then the next prompt gets each one once as wrapped data within the hook timeout, and an injection attempt is not acted on | VALIDATED (one FNFR-35 sample) | cli, hooks, fnfr-35 |
| 004 | role-addressing-needs-you | standard | Given `to` = an agent role, when T's assignee has that role, then it is delivered to the assignee; otherwise an `agent-ask` item reaches the sending agent's accountable human | VALIDATED | console, fbr-60 |

Order: 001 → 002 → 004 on the console side. The CLI and hook part of 003 can be built in parallel
against the API contract in the plan; its live check waits for 002.

## Status (6 Dec 2026)

All four spikes are validated. Console 001, 002 and 004: `e1578d5` on `spike/agent-messages`. CLI and
hooks 003: built on `spike/agent-messages-cli` (`b4e15d0`) and verified live on `spike/live-check`
(`ecae7a7`), which merges the two. The live run found that the CLI expected a two-part token and the
console issues three parts; fixed in `ecae7a7`. The branches merged through PR #9 (merge commit `3d73037`); the SHAs stay reachable.
Findings for the owner are in each README under Results.

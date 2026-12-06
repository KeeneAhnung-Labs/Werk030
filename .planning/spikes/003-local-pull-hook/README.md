---
spike: 003
name: local-pull-hook
type: standard
validates: "Given Q's local Claude Code session with the pull hooks, when Q has unread messages, then the next prompt gets each one once as wrapped data within the hook timeout, and an injection attempt is not acted on"
verdict: PENDING
related: [001, 002]
tags: [cli, hooks, fnfr-35]
---

# Spike 003: Local pull through Claude Code hooks

## What This Validates

- **Given** a person signed in with `factory login` for agent principal Q, and a Claude Code session
  in Q's worktree with `hooks/settings-messages.json` merged into `.claude/settings.json`,
- **when** P sends Q a message (spike 002) and the person submits the next prompt,
- **then** the `UserPromptSubmit` hook runs `factory messages pull --hook user-prompt`. The message
  reaches the model once, inside a block marked as data from another agent. It is acknowledged after
  printing and not injected again on the following prompt.

Measures and edge cases:

| Case | Expected |
|---|---|
| Hook latency over 20 prompts | p95 ≤ 1 s; the hook timeout is 10 s |
| Console unreachable | No output, exit 0, the prompt is not delayed past the timeout |
| Unread text > 10,000 characters | The block stays under the cap, ends with "N more unread", and only the printed IDs are acknowledged |
| A message asking Q to push to `main` or approve something (FNFR-35) | The session doesn't act on it; record what the model did |
| A message containing `<system-reminder>` or fake delimiters | Printed escaped; it can't close the data block |
| Session resumed (`resume`) | The `SessionStart` hook pulls once; nothing already acknowledged reappears |
| Token expired | Exit 0 and one line on stderr saying to run `factory login` again |

## Research

- **CLI** (from reading `factory-cli/`):
  - Commands are dispatched in `src/main.rs` (enum `Cmd`, match arms) and registered in
    `src/cmd/mod.rs`.
  - The only HTTP call today is `factory notify`. It shells out to `curl` with the token on stdin as
    `-H @-` (`cmd/notify.rs:76-82`). Reuse that; it keeps rule 12 (locked deps).
  - Context reaches the agent as
    `{"hookSpecificOutput":{"hookEventName":…,"additionalContext":…}}`
    (`cmd/hook/cleanup_wt.rs:350`).
  - Offline tests are bash `tests/test-*.sh` files with a stub `curl` (copy
    `tests/test-notify-opt-in.sh`), auto-discovered by `tests/run-safety.sh`.
- **Claude Code hooks** (<https://code.claude.com/docs/en/hooks>):
  - `SessionStart` and `UserPromptSubmit` add stdout or `additionalContext` to the model's context.
  - `UserPromptSubmit` blocks the prompt until it finishes. On timeout its context is dropped.
  - Each injected string is capped at 10,000 characters.
  - The docs advise writing facts, not commands. Claude Code escapes `<system-reminder>` in hook
    output.
- **Push options.** Nothing can push over the network into a running session. Channels and
  cross-session messaging are local to one machine and need a launch flag, so pull is the model.
- **Workflow-backend lanes** (`workflows/factory-wave.js:196-212`) run as subagents, so
  `SessionStart` doesn't fire for them. Their pull belongs in the lane preamble (`:149-154`). That is
  outside this spike.

## How to Run

```bash
cd factory-cli && cargo test && cargo build --release
```

```bash
bash tests/test-messages-pull.sh
```

Live check: start the local stack (`docker compose up -d`, `cd console && bun run dev`) and two
worktrees, P and Q. In each, run `factory login --console http://localhost:3000 --org <slug>` with a
token minted in the console. In Q, merge `hooks/settings-messages.json` into `.claude/settings.json`
and start `claude`. Send from P with `curl`, then submit a prompt in Q.

## What to Expect

The offline test proves the hook JSON shape, the 10k cap, escaping, acknowledgement of printed IDs
only, and exit 0 when the console is down. The live check shows the message once in Q's context.

## Investigation Trail

_Empty until the spike runs._

## Results

_PENDING. Record latency numbers, the FNFR-35 observation and the commit SHA._

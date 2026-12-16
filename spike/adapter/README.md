# Box 1.4 — Adapter spike

**Goal:** prove `@paperclipai/adapter-claude-local`'s `execute(ctx)` runs a Claude Code
task in a git worktree without contacting the Paperclip server.

**Pass condition:** the task completes and prints tokens/cost.  
**Fail condition:** "connection refused" to `localhost:19999` — the adapter needs the server.

## Run it

```bash
cd spike/adapter
bun install         # fetches @paperclipai/adapter-claude-local
bun spike           # runs run.ts
```

Requires Bun ≥ 1.1, `ANTHROPIC_API_KEY` set, and `git` on PATH.

## Record the results in docs/03-DELIVERY-PLAN.md

After a successful run, copy the numbers printed at the end into the
§1.4 write-up:

```
adapter version: <from bun.lockb>
tokens/card: N
cost/card: $X.XXXX
wall time: Xs
server-free: yes
```

If `execute` has different field names than expected, check:

```bash
node -e "console.log(Object.keys(require('@paperclipai/adapter-claude-local')))"
```

Then adjust `run.ts` accordingly.

## What this answers

How option C runs agents. Gate G1 chose option C on 16 Dec 2026, so the spike no longer decides between A and C:
- **Spike passes** → the workers can use the adapter with our own console context.
- **Spike fails** → the workers stay on `claude -p`.

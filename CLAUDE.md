# CLAUDE.md

@AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# SoulTech Factory

One system where people set goals and approve, and agents do the work, for every SoulTech
product. Business requests become specs, specs become tested PRs, and merges become launch content.

**Today the repo holds only the design docs.** Code starts at box 0.1 of
`docs/03-DELIVERY-PLAN.md` §8, which imports factory-board (`EricTechPro/super-board@d0b7d5a`, MIT)
into the root. To build, follow `docs/05-BUILD-PROMPT.md`. It works only on Phases 0–1 until the CTO
confirms Gate G1.

Where this section and the generic Ruflo section below disagree, this section wins. For example,
there is no `npm run build && npm test` here.

## Docs, and which one decides what

| File | Decides | IDs |
|---|---|---|
| `docs/01-BRD.md` | **What** the factory does and why: roles (human and agent), RACI, requirements, business rules, pending decisions D1–D6 | `FBR-xx`, `FRN-xx`, goals `G1–G8` |
| `docs/02-NFR.md` | **How well**: measurable targets, how each is verified, the 25 Nov 2026 baselines | `FNFR-xx` |
| `docs/03-DELIVERY-PLAN.md` | **How and when**: options, architecture, decisions, phases 0–4, risks, the progress checklist (§8) | `FADR-xx` |
| `docs/04-SOULTECH-CONTEXT.md` | Products, their verify commands, and the non-negotiable rules every agent follows | — |

- **Stable IDs.** Never renumber them. Add a new ID at the end of its group, cite it from the
  other docs where it applies, and keep the NFR traceability table (§11) current.
- The `F` prefix keeps these IDs apart from the product docs' `BR-xx`, `NFR-xx`, `UC-xx` and
  `ADR-xxxx` in `~/Consulting/SoulTech/docs/`, which tickets also cite.
- **Progress boxes** in the plan's §8 are ticked only when their check passes, with the commit SHA
  next to them.
- **Check that every cited ID is defined** before committing doc changes:

```bash
cd docs && comm -13 <(grep -hoE '^\| (FBR|FNFR|FRN|FADR)-[0-9]+' *.md | sed 's/^| //' | sort -u) <(grep -hoE '\b(FBR|FNFR|FRN|FADR)-[0-9]+' *.md | sort -u)
```

It prints nothing when every ID resolves.

## Architecture (planned in docs/03-DELIVERY-PLAN.md §3)

A modular monolith in this one repo:

- **Root keeps factory-board's layout** (`skills/`, `scripts/`, `hooks/`, `workflows/`, `tests/`) so
  upstream fixes still merge. These are the engineering lanes: build → QA → review → merge gate,
  driven by a GitHub Project board.
- **`factory-cli/`** is a Rust CLI that replaces factory-board's bash/Python glue.
  - Each old script path stays as a one-line shim (`exec factory <subcommand> "$@"`), so skills,
    workflows and the shell test suite don't change.
  - Hooks call `factory hook <name>` directly.
  - Behaviour and exit codes stay identical: 7 human merge, 8 needs you, 9 verify config, 64 bad
    read, 78, 79 halt.
  - Dependencies are limited to clap, serde/serde_json, anyhow, regex and globset. It shells out to
    `gh` and `git`.
- **`console/`** is a Nuxt 4 app on Bun: a Nitro BFF for the es-419 UI and API, plus a separate
  `workers/` process from the same codebase (queue, routines, budgets, GitHub sync). The two talk
  over NATS. There is no Fastify. This is the same pattern `soultech-marketplace-web` uses.
- **`crews/`** is FastAPI + crewAI for non-code agents (spec, launch, summary, marketing). Calls
  to it are HMAC-signed with the `signedProxyHeaders` scheme (ADR-0017).
- **Agent runs** use `@paperclipai/adapter-claude-local` from npm, pinned. Paperclip's other code
  isn't copied: its designs for orgs, the wake queue, budgets, routines and approvals are rewritten
  small in `console/`.

Cross-cutting ideas the code must keep:

- **Agents are principals.** People and agents share one principal model
  (`kind = human | agent`). An agent proposes and does work, and a human approves and is accountable
  for it. An approval that policy reserves for a human checks the kind.
- **One home per fact.** GitHub owns code, dev cards and PRs. The console's Postgres owns orgs,
  agents, approvals, budgets, routines, runs and the audit log. The console mirrors GitHub and
  changes card status only through the GitHub API.
- **Every org is a tenant.** Market text comes from org settings, never from code or prompts.

## Commands

None exist yet. After box 0.1 imports factory-board, these come from the plan and from upstream:

```bash
bash tests/run-safety.sh
```

```bash
bash tests/test-guard-hooks.sh
```

```bash
cd factory-cli && cargo test
```

```bash
cd factory-cli && cargo build --release
```

`tests/run-safety.sh` is factory-board's offline suite: run it before and after every step. Each
`tests/test-*.sh` runs on its own; `test-guard-hooks.sh` is one example. The console's and crews'
commands get added here when Phase 2 and Phase 3 set them up.

## Rules for working here

- Follow the non-negotiable rules in `docs/04-SOULTECH-CONTEXT.md`.
- Name **roles** in docs, templates and skills (CTO, CEO, commercial lead, marketing team,
  engineer, agent roles), never people.
- Text that Business or Marketing reads is es-419. Everything else is English.
- Never touch `discover-stc-*`, other products' boards, the staging VPS or the product repos from
  here. Ask before any GitHub write outside this repo, including creating sandbox repos or Projects.
- Don't install or run Paperclip. The CTO runs that pilot.
- At most 1–2 Opus subagents at a time. Each writing agent gets its own worktree and files that no
  other agent touches.
- Commits are short (what changed and why). Lane commits carry a `Factory-Run: <run_id>` trailer
  once Phase 1 adds it.

---

# Ruflo — Claude Code Configuration

## Rules

- Do what has been asked; nothing more, nothing less
- NEVER create files unless absolutely necessary — prefer editing existing files
- NEVER create documentation files unless explicitly requested
- NEVER save working files or tests to root — use `/src`, `/tests`, `/docs`, `/config`, `/scripts`
- ALWAYS read a file before editing it
- NEVER commit secrets, credentials, or .env files
- NEVER add a `Co-Authored-By` trailer to user commits unless this project's `.claude/settings.json` has `attribution.commit` set (#2078). The Claude Code Bash tool may suggest one in its default commit-message template — ignore it. `Co-Authored-By` is semantic authorship attribution under git/GitHub convention; the tool is the facilitator, not a co-author.
- Keep files under 500 lines
- Validate input at system boundaries

## Ruflo Capability Brain & Implementation Loop

Ruflo is the coordination ledger and policy decision point. Claude Code is the
executor: after a Ruflo coordination call, continue implementing the task.

When it is registered, call
`guidance_brain({ mode: "recommend", task: "..." })` before complex Ruflo
work. Use its live registry instead of guessing tool names. Treat
`registered`, `configured`, `reachable`, `healthy`, and `authorized`
as separate facts. If the brain is unavailable, continue with the compatible
`guidance_recommend` tool, CLI discovery, and repository instructions.

Follow the returned loop:

1. Recall memory and ADR constraints.
2. Inspect source, runtime, dependencies, policy, and health.
3. Route to the smallest capable topology, agents, skills, and tools.
4. Plan acceptance criteria, safety envelope, ownership, and validation.
5. Execute in isolated scopes; the coding agent performs the work.
6. Test focused, regression, and failure paths.
7. Validate types, security, policy, compatibility, and artifacts.
8. Benchmark a source-bound candidate against a source-bound baseline.
9. Optimize measured bottlenecks without weakening safety.
10. Bind claims and evidence to exact source/build receipts.
11. Reconcile concurrent handoffs and disclose limitations.
12. Publish only through a separately authorized release gate.

### Concurrency and authority

- Never allow two writers in one worktree; give each writing agent an isolated
  worktree and explicit file ownership.
- Read-only research may run concurrently and report findings to the owner.
- Only the integration owner edits shared manifests and lockfiles or reconciles
  overlapping changes.
- A child may drop capabilities but cannot add tools, network, secrets, spend,
  concurrency, namespaces, or delegation depth.
- A lease or claim coordinates ownership; it does not authorize a side effect.
- Darwin, Flywheel, MetaHarness, memory, and neural systems may propose or
  evaluate candidates but cannot self-promote or expand their SafetyEnvelope.
- Bind tests, benchmarks, policy decisions, and release evidence to an exact
  commit or immutable dirty-worktree snapshot.

## Agent Comms (SendMessage-First Coordination)

Named agents coordinate via `SendMessage`, not polling or shared state.

```
Lead (you) ←→ architect ←→ developer ←→ tester ←→ reviewer
              (named agents message each other directly)
```

### Spawning a Coordinated Team

```javascript
// ALL agents in ONE message, each knows WHO to message next
Agent({ prompt: "Research the codebase. SendMessage findings to 'architect'.",
  subagent_type: "researcher", name: "researcher", run_in_background: true })
Agent({ prompt: "Wait for 'researcher'. Design solution. SendMessage to 'coder'.",
  subagent_type: "system-architect", name: "architect", run_in_background: true })
Agent({ prompt: "Wait for 'architect'. Implement it. SendMessage to 'tester'.",
  subagent_type: "coder", name: "coder", run_in_background: true })
Agent({ prompt: "Wait for 'coder'. Write tests. SendMessage results to 'reviewer'.",
  subagent_type: "tester", name: "tester", run_in_background: true })
Agent({ prompt: "Wait for 'tester'. Review code quality and security.",
  subagent_type: "reviewer", name: "reviewer", run_in_background: true })

// Kick off the pipeline
SendMessage({ to: "researcher", summary: "Start", message: "[task context]" })
```

### Patterns

| Pattern | Flow | Use When |
|---------|------|----------|
| **Pipeline** | A → B → C → D | Sequential dependencies (feature dev) |
| **Fan-out** | Lead → A, B, C → Lead | Independent parallel work (research) |
| **Supervisor** | Lead ↔ workers | Ongoing coordination (complex refactor) |

### Rules

- ALWAYS name agents — `name: "role"` makes them addressable
- ALWAYS include comms instructions in prompts — who to message, what to send
- Spawn ALL agents in ONE message with `run_in_background: true`
- After spawning, continue independent local work; wait only when a dependency
  genuinely blocks progress
- Do not poll repeatedly — agents message back or complete automatically
- Give every writing agent an isolated worktree and a non-overlapping file scope

## Swarm & Routing

### Config
- **Topology**: hierarchical-mesh (anti-drift)
- **Max Agents**: 15
- **Memory**: hybrid
- **HNSW**: Enabled
- **Neural**: Enabled

```bash
npx @claude-flow/cli@3.80.0 swarm init --topology hierarchical --max-agents 8 --strategy specialized
```

### Agent Routing

| Task | Agents | Topology |
|------|--------|----------|
| Bug Fix | researcher, coder, tester | hierarchical |
| Feature | architect, coder, tester, reviewer | hierarchical |
| Refactor | architect, coder, reviewer | hierarchical |
| Performance | perf-engineer, coder | hierarchical |
| Security | security-architect, auditor | hierarchical |

### When to Swarm
- **YES**: 3+ files, new features, cross-module refactoring, API changes, security, performance
- **NO**: single file edits, 1-2 line fixes, docs updates, config changes, questions

### 3-Tier Model Routing

| Tier | Handler | Use Cases |
|------|---------|-----------|
| 1 | Agent Booster (WASM) | Simple transforms — skip LLM, use Edit directly |
| 2 | Haiku | Simple tasks, low complexity |
| 3 | Sonnet/Opus | Architecture, security, complex reasoning |

## Memory & Learning

### Before Any Task
```bash
npx @claude-flow/cli@3.80.0 memory search --query "[task keywords]" --namespace patterns
npx @claude-flow/cli@3.80.0 hooks route --task "[task description]"
```

### After Success
```bash
npx @claude-flow/cli@3.80.0 memory store --namespace patterns --key "[name]" --value "[what worked]"
npx @claude-flow/cli@3.80.0 hooks post-task --task-id "[id]" --success true --store-results true
```

### MCP Tools (use `ToolSearch("keyword")` to discover)

| Category | Key Tools |
|----------|-----------|
| **Memory** | `memory_store`, `memory_search`, `memory_search_unified` |
| **Bridge** | `memory_import_claude`, `memory_bridge_status` |
| **Swarm** | `swarm_init`, `swarm_status`, `swarm_health` |
| **Agents** | `agent_spawn`, `agent_list`, `agent_status` |
| **Hooks** | `hooks_route`, `hooks_post-task`, `hooks_worker-dispatch` |
| **Security** | `aidefence_scan`, `aidefence_is_safe`, `aidefence_has_pii` |
| **Hive-Mind** | `hive-mind_init`, `hive-mind_consensus`, `hive-mind_spawn` |

### Background Workers

| Worker | When |
|--------|------|
| `audit` | After security changes |
| `optimize` | After performance work |
| `testgaps` | After adding features |
| `map` | Every 5+ file changes |
| `document` | After API changes |

```bash
npx @claude-flow/cli@3.80.0 hooks worker dispatch --trigger audit
```

## Agents

**Core**: `coder`, `reviewer`, `tester`, `planner`, `researcher`
**Architecture**: `system-architect`, `backend-dev`, `mobile-dev`
**Security**: `security-architect`, `security-auditor`
**Performance**: `performance-engineer`, `perf-analyzer`
**Coordination**: `hierarchical-coordinator`, `mesh-coordinator`, `adaptive-coordinator`
**GitHub**: `pr-manager`, `code-review-swarm`, `issue-tracker`, `release-manager`

Any string works as a custom agent type.

## Build & Test

- ALWAYS run tests after code changes
- ALWAYS verify build succeeds before committing

```bash
npm run build && npm test
```

## CLI Quick Reference

```bash
npx @claude-flow/cli@3.80.0 init --wizard           # Setup
npx @claude-flow/cli@3.80.0 swarm init --v3-mode     # Start swarm
npx @claude-flow/cli@3.80.0 memory search --query "" # Vector search
npx @claude-flow/cli@3.80.0 hooks route --task ""    # Route to agent
npx @claude-flow/cli@3.80.0 doctor --fix             # Diagnostics
npx @claude-flow/cli@3.80.0 security scan            # Security scan
npx @claude-flow/cli@3.80.0 performance benchmark    # Benchmarks
```

26 commands, 140+ subcommands. Use `--help` on any command for details.

## Setup

```bash
claude mcp add claude-flow -- npx -y ruflo@3.80.0 mcp start
npx ruflo@3.80.0 doctor --fix
```

> The background `daemon` is optional. It runs interval workers that each spawn
> a headless `claude` session, so it consumes tokens continuously. Start it only
> if you want those sweeps: `npx ruflo@3.80.0 daemon start` (self-stops after 12h
> by default; `--ttl 0` to disable, `daemon status --all` to audit running daemons).

**Agent tool** handles execution (agents, files, code, git). **MCP tools** handle coordination (swarm, memory, hooks). **CLI** is the same via Bash.

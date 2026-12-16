# CLAUDE.md

@AGENTS.md

This file gives Claude Code the repo-specific guidance that `AGENTS.md` does not cover.

# Werk030

A software factory where people set goals and approve, and agents do the work, for every product
a team runs. Business requests become specs, specs become tested PRs, and merges become launch
content. Docs say **Werk030**; code says **factory**.

Start a build session with `docs/05-BUILD-PROMPT.md`. Known gaps are in `docs/RENAME-PLAN.md` §8:
read them before claiming something works.

## Docs, and which one decides what

| File | Decides | IDs |
|---|---|---|
| `docs/01-BRD.md` | **What** the factory does and why: roles (human and agent), RACI, requirements, business rules, pending decisions D1–D7 | `FBR-xx`, `FRN-xx`, goals `G1–G8` |
| `docs/02-NFR.md` | **How well**: measurable targets, how each is verified, the baselines | `FNFR-xx` |
| `docs/03-DELIVERY-PLAN.md` | **How and when**: options, architecture, decisions, phases, risks, the progress checklist (§8) | `FADR-xx` |
| `docs/templates/ADOPTER-CONTEXT.md` | The shape of an adopter's products, verify commands and non-negotiable rules; adopters keep their copy at `docs/ADOPTER-CONTEXT.md` in their own repo | — |

- **Stable IDs.** Never renumber or delete them. Add a new ID at the end of its group, cite it from
  the other docs where it applies, and keep the NFR traceability table (§11) current. An ID that no
  longer applies is marked **withdrawn** in its row.
- The `F` prefix keeps these IDs apart from a product's own `BR-xx`, `NFR-xx`, `UC-xx` and
  `ADR-xxxx`, which tickets also cite.
- **Progress boxes** in the plan's §8 are ticked only when their check passes, with the commit SHA
  next to them.
- **Check that every cited ID is defined** before committing doc changes:

```bash
cd docs && comm -13 <(grep -hoE '^\| (FBR|FNFR|FRN|FADR)-[0-9]+' *.md | sed 's/^| //' | sort -u) <(grep -hoE '\b(FBR|FNFR|FRN|FADR)-[0-9]+' *.md | sort -u)
```

It prints nothing when every ID resolves.

**GSD planning** lives in `.planning/` (`PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`,
the codebase map). It plans; `docs/` decides. Every planning item cites the `docs/` IDs, and a new
requirement or decision gets its ID in `docs/` first. Run `/gsd-progress` to see where it stands.

## Architecture (docs/03-DELIVERY-PLAN.md §3)

A modular monolith in this one repo:

- **Root lanes** (`skills/`, `scripts/`, `hooks/`, `workflows/`, `tests/`): build → QA → review →
  merge gate, driven by a GitHub Project board. They come from an upstream MIT project; credit is in `NOTICE`.
- **`factory-cli/`** builds the Rust binary `factory`, which replaces the lanes' bash/Python glue.
  - Old script paths stay as one-line shims (`exec factory <subcommand> "$@"`).
  - Hooks call `factory hook <name>` directly.
  - Exit codes are semantic: 7 human merge, 8 needs you, 9 verify config, 64 bad read, 78, 79 halt.
  - Dependencies are limited to clap, serde/serde_json, anyhow, regex and globset. It shells out
    to `gh` and `git`.
  - Env vars are `FACTORY_*` (`FACTORY_DIR`, `FACTORY_CLI`, …).
- **`console/`** is a Nuxt 4 app on Bun: a Nitro BFF for the English UI and API, plus a separate
  `workers/` process from the same codebase (queue, routines, budgets, GitHub sync). They talk over
  NATS. There is no Fastify.
- **`crews/`** is FastAPI + crewAI for non-code agents (spec, launch, summary, marketing). Calls to
  it are HMAC-signed. Prompts are English; output follows the task's `locale`.
- **Agent runs** are `claude -p` in a throwaway Docker container (`workers/sandbox.ts`), published as a
  draft PR. `@paperclipai/adapter-claude-local` is still an open decision; it would have to run in that
  container. Paperclip's other code isn't copied.

Cross-cutting ideas the code must keep:

- **Agents are principals.** People and agents share one principal model (`kind = human | agent`).
  An agent proposes and does work; a human approves and is accountable. An approval that policy
  reserves for a human checks the kind.
- **One home per fact.** GitHub owns code, dev cards and PRs. The console's Postgres owns orgs,
  agents, approvals, budgets, routines, runs and the audit log. The console changes card status
  only through the GitHub API.
- **Every org is a tenant.** Market text comes from org settings, never from code or prompts.

## Commands

```bash
bash tests/run-safety.sh
```

```bash
cd factory-cli && cargo test
```

```bash
cd factory-cli && cargo build --release
```

```bash
cd console && bun test tests
```

```bash
cd crews && uv run ruff check . && uv run pytest -m "not live"
```

`tests/run-safety.sh` is the offline suite: run it before and after every step. Each
`tests/test-*.sh` also runs on its own (for example `bash tests/test-factory-guards.sh`).

## Rules for working here

- Follow the hard rules in `AGENTS.md`.
- Name **roles** in docs, templates and skills (owner, engineer, approver, marketing, sponsor,
  agent roles), never people. No company, product or market names.
- The console UI, code and docs are English. Agent-written content follows the org's `locale`.
- Never commit to an adopted product repo from here. Ask before any GitHub write outside this repo,
  including creating repos or Projects.
- Don't install or run Paperclip.
- At most 1–2 Opus subagents at a time. Each writing agent gets its own worktree and files that no
  other agent touches.
- Commits are short (what changed and why), with no `Co-Authored-By`. Lane commits carry a
  `Factory-Run: <run_id>` trailer.

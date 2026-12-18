---
id: 2026-11-28-factory-adoption
type: guide
title: "Werk030 — adoption guide for product repos"
created: 2026-11-28
updated: 2026-11-30
---

# Adoption guide

How to connect a product repo (the examples use org `acme` and repo `acme-web`) to Werk030.
For the step-by-step agent runbook with a check after every step, see
[`runbook/onboard-org.md`](runbook/onboard-org.md).

Werk030 has two layers. You can adopt either or both:

| Layer | What it gives you | Needs |
|---|---|---|
| 1 · Pipeline | Guard hooks, `factory-*` skills, board automation | the `factory` binary, a GitHub Project board |
| 2 · Agent runs | Spec, launch and marketing crews, the console | the factory stack running (`docker compose up -d`) |

---

## Prerequisites

### Build the `factory` binary

```bash
cd <factory-repo>/factory-cli
cargo build --release            # binary: target/release/factory
export PATH="$PATH:$(pwd)/target/release"
factory --help
```

### Or download a released binary

No clone and no Rust. This is enough for a repository that already has the factory files; adding
them to a repository, or updating them, still needs a clone of the factory repo.

Each release carries `factory-aarch64-macos`, `factory-aarch64-linux`, `factory-x86_64-linux` (the
usual choice in WSL) and `SHA256SUMS`. If the repository has no release yet, build from source.
Replace `<owner>/<repo>` with the factory repository:

```bash
base=https://github.com/<owner>/<repo>/releases/latest/download
f=factory-x86_64-linux
(cd "$(mktemp -d)" && curl -fsSL -O "$base/$f" -O "$base/SHA256SUMS" \
  && grep " $f\$" SHA256SUMS | shasum -a 256 -c - \
  && mkdir -p ~/.local/bin && install -m 755 "$f" ~/.local/bin/factory)
~/.local/bin/factory --version
```

`~/.local/bin` must be on `PATH`. A product repository may also hold a copy at `.agents/bin/factory`,
which skills calling that path use, so replace it too. Run the same commands again to update. The Linux
binaries are statically linked. The x86_64 one is tested by the release's Rust tests only, not by the
full safety suite (FNFR-74 names macOS arm64 and Linux arm64).

### Helper skills come with the install

The lanes route to Matt Pocock's helper skills ([mattpocock/skills](https://github.com/mattpocock/skills):
`tdd`, `diagnosing-bugs`, `implement`, `codebase-design`, `code-review`, `domain-modeling`,
`ask-matt`), and `skills-ready` halts a run without them. `install.sh` (and so
`factory adopt` and `factory update`) adds the missing ones to the repo's `.agents/skills/` with `npx`;
a skill the repo already has under the same name is kept. Commit them with the rest of the install,
so each dev gets them with the clone and installs nothing. It needs Node (`npx`) on the machine that
runs the install; `--no-helpers` or `FACTORY_NO_HELPERS=1` skips the step.

### Write the adopter context

Each adopter keeps its own company facts in its own repo, never in this one. Copy
[`templates/ADOPTER-CONTEXT.md`](templates/ADOPTER-CONTEXT.md) into the product repo as
`docs/ADOPTER-CONTEXT.md` and fill it in: products, verify commands, protected paths,
non-negotiable rules, and market and locale notes. `factory-rules`, `factory-build`,
`factory-review` and `factory-copy-review` read it.

---

## Layer 1 — Pipeline

**Prerequisite:** the board must be set up in the target repo. Open a session there and run
`/factory-board onboard` first if `.claude/factory-board/configs/` is empty. The wizard asks for the
GitHub owner and repo, the Project number, the base branch, the columns and the merge policy, and
writes `.claude/factory-board/configs/<repo>.json`.

### Adopt

```bash
# Interactive wizard, from a session in the factory repo:
/factory-adopt ../acme-web

# Or the CLI directly:
factory factory-adopt ../acme-web --factory-dir <factory-repo>   # or set FACTORY_DIR
factory factory-adopt ../acme-web --dry-run                     # show changes only
```

`factory factory-adopt`:

- creates the shared `.agents/{bin,skills,workflows,hooks}` tree in the target repo;
- symlinks the factory scripts into `.agents/bin/` and the factory skills into `.agents/skills/`;
- links `.claude/{bin,skills}` (and `.codex/`, `.opencode/` when those folders exist) to `.agents/`;
- merges the guard hooks into `.claude/settings.json`, keeping a backup of the old file.

```
factory repo
    ↓ absolute symlinks
.agents/
  ├── bin/factory-*            → <factory-repo>/scripts/
  └── skills/factory-*/        → <factory-repo>/skills/
    ↓ relative symlinks
.claude/  .codex/  .opencode/
  ├── bin/factory-*            → ../../.agents/bin/
  └── skills/factory-*/        → ../../.agents/skills/
```

One source of truth: changes in the factory repo reach every adopted repo through the links.

`factory update <repo>` (which runs `install.sh`) lays the files out differently: it **copies** the
skills, scripts, workflows and hooks into `.agents/` and points `.claude/` (and the other host
folders) at them with relative links. Only that layout works in a fresh clone on another machine;
the absolute links above point at a path on the machine that ran the adopt.

### Agent hosts and MCP servers

| Host | Skills | MCP file the installer writes |
|---|---|---|
| Claude Code | links in `.claude/skills/` (always) | `.mcp.json` (always) |
| Codex, OpenCode | links in `.codex/`, `.opencode/` | `.codex/config.toml` (marked block), `opencode.json` |
| Cursor, Gemini CLI, Mistral Vibe, Factory Droid | read `.agents/skills/` themselves: no links | `.cursor/mcp.json`, `.gemini/settings.json`, `.vibe/config.toml`, `.factory/mcp.json` |
| omp | reads `.agents/` and `.mcp.json` | nothing extra |

A host is covered when `--hosts` names it or its folder already exists (`.factory/` means Droid).
MCP servers live once in `.agents/mcp.json`, in Claude Code's `.mcp.json` shape. Put secrets in
`env` and `headers` as `${VAR}` only; each host gets its own spelling of that, or a note that it was
skipped (Vibe takes literal values only; Codex and Vibe have no SSE mapping). The installer changes
only the entries it wrote (`.agents/mcp-managed.json`), and a repo's own entry with the same name
wins. After editing `.agents/mcp.json`, run `factory update` or `.claude/bin/factory-mcp.py . claude`
plus the other host names.

### Platforms

macOS and Linux only. Windows is not supported (dropped from the CI matrix, see
`docs/03-DELIVERY-PLAN.md`); releases carry binaries for macOS arm64, Linux arm64 and Linux x86_64:

- Git for Windows checks symlinks out as small text files holding the link target unless
  `core.symlinks` is on and the user may create symlinks (Developer Mode), so `.claude/skills/*`
  arrives as plain files.
- The guard hooks and lane scripts need bash, `python3`, `gh` and the `factory` binary.

On a Windows machine, work inside WSL2 (Ubuntu): clone the repo in the Linux file system (not
under `/mnt/c`) and install `factory` there, from a release or with `cargo build --release`.

### Verify

```bash
cd ../acme-web
ls -la .claude/skills/ | grep factory
ls -la .claude/bin/ | grep factory | head -5
```

Then, in a Claude Code session in the product repo: `/factory-board status`.

### What you get

| Skill | What it does |
|---|---|
| `/factory-board` | Runs the board: picks Ready cards and drives build → QA → review → merge gate |
| `/factory-build` | Build lane: takes a card, implements it, opens a PR |
| `/factory-qa` | QA lane: tests a PR |
| `/factory-review` | Review lane and merge gate |
| `/factory-collect` | Triage: finds problems and files them on the board |
| `/factory-spec` | Turns a business request into proposed dev cards |
| `/factory-launch` | Launch drafts for a merged customer-facing PR, in the org's locale |
| `/factory-copy-review` | Reviews UI copy against the org's locale, market settings and brand voice |
| `/factory-rules` | Generic factory rules plus the rules in `docs/ADOPTER-CONTEXT.md` |
| `/agent-messages` | How an agent asks, answers and treats messages through the console (FBR-64, local development only) |

Guard hooks (all run as `factory hook <name>`):

| Hook | Blocks |
|---|---|
| `guard-secrets` | Committing `.env`, credentials, PEM keys |
| `guard-key-literals` | Hardcoded API keys and tokens |
| `guard-worktree-path` | Writes outside the agent's worktree |
| `guard-delete-outside` | Deletes outside the project |
| `guard-outward` | An agent merging, approving, releasing, publishing or writing the approving `done` |
| `guard-protected-push` | Pushes to protected branches |

The hooks run inside the agent's own process and fail open on their own errors
(see `docs/RENAME-PLAN.md` §8.2). Treat them as guard rails, not as a security boundary.

### Slack team channel (optional, off by default)

Board moves and `factory notify` lines can post to the team's Slack channel (FBR-63). It is a
per-repo choice: `/factory-board onboard` asks at step 6 (recommended answer: No) and records it as
`notifications.slack` in the board config. The `factory` CLI posts only when the active board
config says `true`. A Slack token on the machine (`FACTORY_SLACK_TOKEN`, or `FACTORY_SLACK_ENV_CMD`)
does not turn posting on by itself, so a personal token never posts for a repo that said No. To turn
it on later, set `"notifications": { "slack": true }` in `.claude/factory-board/configs/<slug>.json`
and follow `docs/runbook/slack-channel.md` → S4.

### Repo profile

Agents need a profile of the repo: stack, default branch, verify commands, protected paths, lane
defaults. Keep it in the product repo, as `docs/ADOPTER-CONTEXT.md` and, if you want a slash command,
`.claude/skills/<repo>/SKILL.md`:

```markdown
---
name: <repo>
description: Repo profile for <repo>. Load before making any changes to this repo.
---

# <repo> — repo profile

**Stack:** <frontend>, <backend>
**Verify commands:** <list>
**Lane defaults:** UI only → Green; new features → Yellow; DB/auth → Red
**Rules:** see docs/ADOPTER-CONTEXT.md
```

---

## Layer 2 — Agent runs

### Start the stack

```bash
cd <factory-repo>
cp console/env.example console/.env     # first time; fill the secrets it lists
docker compose up -d
docker compose ps
curl http://localhost:3000/api/health   # console (after `cd console && bun run dev`)
curl http://localhost:8001/health       # → {"status":"ok","service":"crews"}
```

Sign in to the console at `http://localhost:3000` with the dev ZITADEL admin. The dev instance,
project and client settings are in `console/env.example`.

### Create the org

```bash
bash scripts/factory-org-bootstrap.sh acme "Acme" \
  --repo-url "https://github.com/<owner>/acme-web"
# add --installation-id <id> once the GitHub App is installed on the repo
```

Set the org's `locale` (the language agents write content in, default `en`) and market settings in
the console under the org's settings. The console UI itself is English only.

### Trigger a crew run

```bash
bash scripts/factory-run-trigger.sh acme spec \
  --repo-url "https://github.com/<owner>/acme-web"
docker logs factory-crews-1 --follow
```

Crew types: `spec` · `launch` · `marketing-content` · `marketing-seo`.
Pending approvals: `factory factory-approval list acme`.

---

## Updating an adopted repo

The repo holds copies of the factory's skills, scripts, workflows and guard hooks in `.agents/`,
so it keeps working for every teammate and in CI without a factory checkout. To bring it up to
the current factory, run from anywhere:

```bash
factory update ../acme-web --dry-run    # list what would be added (+) or changed (~); writes nothing
factory update ../acme-web              # pull the factory, build the binary, then refresh the repo
```

The build needs `cargo`. If it fails, the repo is left as it was; without `cargo` the last build is
installed, with a warning. A dry run does not build, so it compares your last build. A repo that gets
its helper skills from somewhere else sets `FACTORY_NO_HELPERS=1`.

`factory update` (long form `factory factory-update`) runs the factory's `install.sh` against the
repo, so an update does exactly what a fresh install does:

- **Refreshed:** every factory skill the repo has (the board lanes plus any other, such as
  `factory-spec` or `gsd-bridge`), the scripts, the `factory` binary, the workflows and the guard
  hooks. Stale files inside a factory skill are removed.
- **Untouched:** the team's own skills, scripts and hooks, and the keys of `.claude/settings.json`;
  guard hooks are merged in once, never duplicated. A repo installed with `--no-hooks` stays without them.
- **Linked:** `.claude/`, `.codex/` and `.opencode/` point at `.agents/` with relative links, so
  the result can be committed.
- **Migrated first:** a repo adopted under the old names gets its board state moved to
  `.claude/factory-board/` and `docs/factory-board/`, the originals parked in `.factory-archive/`,
  dead old-name links removed and old hook commands rewritten to `factory hook …`.

The command finds the factory through `FACTORY_DIR`, `--factory-dir <path>`, or the binary's own
place inside the factory checkout. `--no-pull` skips the `git pull`. Review the diff in the
product repo and commit it there like any other change.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `factory: command not found` | Build it (see Prerequisites) and add `factory-cli/target/release` to `PATH` |
| `cannot determine factory root` | Pass `--factory-dir <factory-repo>` or set `FACTORY_DIR` |
| `/factory-board` not found | `ls -la .claude/skills/factory-board`; it should point to `../../.agents/skills/factory-board`. Re-run `factory factory-adopt .` |
| Scripts not found | `ls -la .agents/bin/ \| grep factory`; re-run `factory factory-adopt .` |
| Board not connecting | `jq '.project' .claude/factory-board/configs/*.json`, then `gh project field-list <number> --owner <owner>` |
| `postgres not running` | `cd <factory-repo> && docker compose up -d` |

## Board state

```bash
cat .claude/factory-board/active          # current config slug
ls .claude/factory-board/configs/         # configs (commit these)
ls .claude/factory-board/inflight/        # cards in progress (don't commit)
```

Keep the configs in git; keep `active`, `inflight/` and `cache/` out of it. Mark every PR with
`Lane: green/yellow/red`.

## Open items before production use

| Item | Needed for |
|---|---|
| GitHub App installation ID per repo | Workers opening PRs in product repos |
| A hosting target for the stack | Running the console and crews outside a laptop |
| The known gaps in `docs/RENAME-PLAN.md` §8 | End-to-end console runs, enforced isolation |

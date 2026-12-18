---
name: factory-adopt
description: Interactive wizard that fully onboards a product repo into the Werk030 factory pipeline — equivalent to /factory-board onboard but for the factory layer. 7 steps — checks, factory-board, skills+hooks, labels, AGENTS.md, org DB, review. Use when the user says "/factory-adopt", "onboard this repo to the factory", "set up factory for <repo>", "factory installation", or "adopt <repo>".
---

# factory-adopt — factory onboarding wizard

7 numbered steps. Each opens with the agenda strip and `N of 7 · <emoji> <Name> — <one short why>`. Run all checks first, fix silently what can be fixed, ask only when a decision is genuinely needed.

## Start screen

Print this before step 1 (nothing asked yet):

```
⏺ Factory setup — 7 steps. Enter takes the recommended answer.
  1 🔍 Checks        verify prerequisites
  2 🔧 Factory board   set up the delivery board
  3 🔗 Skills        link factory skills + guard hooks
  4 🏷️  Labels        factory lane and request labels on GitHub
  5 📜 AGENTS.md     add factory rules block
  6 🏢 Org           register in factory DB
  7 ✅ Review        confirm everything, print what's left
  Stop any time; re-run continues from last step.
```

Save progress to `<target-repo>/.claude/factory-onboard-answers.json` after each step so re-runs resume.

## Agenda strip (prefix every step heading)

```
✓ 1 Checks · ✓ 2 Factory board · 3 Skills · 4 Labels · 5 AGENTS.md · 6 Org · 7 Review
⏺ 3 of 7 · 🔗 Skills — factory slash commands land here.
```

---

## Step 1 · 🔍 Checks

Run all in parallel, report one line each:

```bash
# factory in PATH?
which factory 2>/dev/null && echo "✓ factory: $(which factory)" || echo "✗ factory not found"

# Factory root: $FACTORY_DIR, else the repo this skill runs from
FACTORY="${FACTORY_DIR:-$(git rev-parse --show-toplevel)}"
[ -d "$FACTORY/skills" ] && echo "✓ factory: $FACTORY" || echo "✗ factory not found at $FACTORY"

# Factory postgres
docker exec factory-postgres-1 true 2>/dev/null && echo "✓ postgres: running" || echo "✗ postgres: not running"

# gh CLI auth
gh auth status 2>&1 | grep -q "Logged in" && echo "✓ gh: authenticated" || echo "✗ gh: not authenticated"

# Target repo
ls <target-repo>/package.json 2>/dev/null && echo "✓ target: found" || ls <target-repo>/*/package.json 2>/dev/null | head -1
```

**Blockers — stop and instruct:**
- `factory not found` → `cd "$FACTORY/factory-cli" && cargo build --release`, then add `$FACTORY/factory-cli/target/release` to `PATH`
- `postgres not running` → `cd "$FACTORY" && docker compose up -d`
- `gh not authenticated` → `gh auth login`

**Non-blockers — note and continue:**
- Target repo path unknown → ask via `AskUserQuestion`

---

## Step 2 · 🔧 Factory board

Check if factory-board is configured in the target repo:

```bash
ls <target-repo>/.claude/factory-board/configs/ 2>/dev/null | head -3
```

**If configs exist:** `✓ Factory board already configured` — skip to Step 3.

**If not configured:**

```
AskUserQuestion:
  question: "Factory board is not set up in <repo-name>. Set it up now?"
  options:
    - Run /factory-board onboard now (Recommended)
    - Skip — I'll set it up later
```

If "Run now": load the `factory-board` skill and invoke `factory-board onboard` for the target repo. Wait for it to complete, then continue to Step 3.

If "Skip": note it as pending, continue. Factory skills will work but `factory-build`/`factory-qa`/`factory-review` won't have a board to operate on.

---

## Step 3 · 🔗 Skills + Guard Hooks

**Fixed for you — no question needed:**

```bash
FACTORY_DIR="$FACTORY" factory factory-adopt <target-repo-path>
```

This symlinks all factory skills into `<target-repo>/.claude/skills/` and merges guard hooks into `<target-repo>/.claude/settings.json`.

Print result:
```
Fixed for you:
  ✓ <n> factory skills linked in .claude/skills/
  ✓ <n> guard hooks added to .claude/settings.json
     guard-secrets · guard-key-literals · guard-worktree-path
     guard-delete-outside · guard-protected-push · guard-outward
```

Then list available slash commands:
```
Now available in <repo-name>:
  /factory-spec        /factory-launch      /factory-copy-review
  /factory-rules       /<repo>
  /factory-build          /factory-qa             /factory-review
  /factory-collect        /factory-adopt
```

---

## Step 4 · 🏷️ Labels

**Fixed for you — no question needed:**

```bash
# Determine GitHub repo (from git remote or ask)
GH_REPO=$(git -C <target-repo> remote get-url origin | sed 's/.*github.com[:/]//' | sed 's/\.git$//')

bash "$FACTORY"/scripts/factory-setup-labels.sh "$GH_REPO"
```

Print which labels were created vs already existed.

If `gh` is not authenticated or the repo doesn't exist on GitHub: note it as pending.

---

## Step 5 · 📜 AGENTS.md

Check if the target repo has an AGENTS.md:

```bash
ls <target-repo>/AGENTS.md 2>/dev/null && head -5 <target-repo>/AGENTS.md
```

**If AGENTS.md exists and already has a factory block** (`grep -q "/factory-rules" AGENTS.md`): skip.

**If AGENTS.md exists but no factory block:**

```
AskUserQuestion:
  question: "Add a factory rules block to AGENTS.md?"
  options:
    - Add factory block (Recommended)
    - Skip
```

**Factory block to append:**

```markdown
---

## Factory pipeline

This repo is connected to the Werk030 factory pipeline.

**Load before any change:** `/factory-rules` (factory rules plus this repo's rules in
`docs/ADOPTER-CONTEXT.md`) and `/<repo-name>` (this repo's profile, if it has one).

**Change lanes:** every PR must include `Lane: green/yellow/red` in the description.
- 🟢 Green — screens, text, tests
- 🟡 Yellow — new features, no money/personal data
- 🔴 Red — DB, access control, money, secrets, infra — review before production

**Agent runs:** triggered by factory workers via GitHub App bot. Never direct pushes.
See `docs/runbook/onboard-org.md` in the factory repo for the full process.
```

**If no AGENTS.md:** create a minimal one with just the factory block.

**Adopter context:** if `<target-repo>/docs/ADOPTER-CONTEXT.md` is missing, copy
`$FACTORY/docs/templates/ADOPTER-CONTEXT.md` there and tell the user to fill it in (products,
verify commands, protected paths, non-negotiable rules, market and locale notes).
`factory-rules`, `factory-build`, `factory-review` and `factory-copy-review` read it.

---

## Step 6 · 🏢 Org

Ask:

```
AskUserQuestion:
  question: "Register this repo in the factory DB?"
  options:
    - Register now (Recommended)
    - Already registered — skip
    - Skip for now
```

If "Register now":

```
AskUserQuestion (up to 3 questions in one call):
  - Org slug (e.g. "acme") — default: inferred from repo name
  - Display name (e.g. "Acme")
  - GitHub App installation ID (from the factory owner — press Enter to skip)
```

Then run:
```bash
bash "$FACTORY"/scripts/factory-org-bootstrap.sh \
  <slug> "<Name>" \
  --repo-url "https://github.com/<GH_REPO>" \
  [--installation-id <id>]
```

---

## Step 7 · ✅ Review

Print a full checklist:

```
⏺ Factory adoption complete

Repo:          <repo-name>  (<GH_REPO>)
Factory root:  <$FACTORY>

✓ Factory board  <configured / skipped>
✓ Skills       <n> linked → .claude/skills/
✓ Guard hooks  <n> rules → .claude/settings.json
✓ Labels       8 factory labels on GitHub
✓ AGENTS.md    factory block added
✓ Context      docs/ADOPTER-CONTEXT.md <present / copied — fill it in>
✓ Org in DB    '<slug>' → http://localhost:3000/orgs/<slug>

Slash commands ready:
  /factory-spec · /factory-launch · /factory-copy-review
  /factory-rules · /factory-build · /factory-qa · /factory-review

Still needs the factory owner:
  ⚠ GitHub App installation ID → enables auto-PR by factory bot
    re-run: bash scripts/factory-org-bootstrap.sh <slug> "<Name>" --installation-id <id>

Test the pipeline:
  bash "$FACTORY"/scripts/factory-run-trigger.sh <slug> spec --repo-url "https://github.com/<GH_REPO>"
```

---

## Argument parsing

```
/factory-adopt [<target-repo-path>]
```

If no path given: list sibling git repos (`ls -d ../*/.git`) and ask:

```
AskUserQuestion:
  question: "Which repo should I onboard into the factory?"
  options:
    - acme-web  (../acme-web)       ← one option per sibling repo found
    - Other (enter path)
```

## Resume

If `.claude/factory-onboard-answers.json` exists in the target repo, read `last_step` and resume from there. Print:

```
⏺ Resuming factory setup — last completed step: <N>
```

## Optional: GSD setup (planning framework)

After the core adoption steps, ask:

```
AskUserQuestion:
  question: "Set up GSD planning in <repo-name>?"
  description: "GSD stores phase plans, goals, and requirements in .planning/ — the factory reads these to generate spec cards automatically."
  options:
    - Set up GSD now (Recommended if doing architecture work)
    - Skip — already set up
    - Skip — will set up later
```

**If "Set up GSD now":**

Check if GSD is already initialized:
```bash
ls <target-repo>/.planning/PROJECT.md 2>/dev/null && echo "already initialized" || echo "not yet"
```

If not initialized: load the `gsd` skill (if available) and run `/gsd-onboard` in the target repo.  
If already initialized: `✓ GSD already set up — run /gsd-bridge to sync plans to factory cards.`

**What GSD + Factory gives you:**
```
/gsd-plan-phase   → writes .planning/phases/NN-PP-PLAN.md
/gsd-bridge       → reads that plan → creates factory spec cards
factory-build/qa    → executes the cards
/gsd-ship         → creates the PR
```

---

## Error recovery

| Error | Fix |
|---|---|
| `factory not found` | `cd "$FACTORY/factory-cli" && cargo build --release`, then add `target/release` to `PATH` |
| `postgres not running` | `cd "$FACTORY" && docker compose up -d` |
| `gh not authenticated` | `gh auth login` |
| `org slug already exists` | Safe to re-run — bootstrap uses `ON CONFLICT DO NOTHING` |
| No installation ID | Org still created; re-run `factory-org-bootstrap.sh --installation-id <id>` once the GitHub App is installed |
| Labels fail (no gh access) | Note as pending; run `scripts/factory-setup-labels.sh <owner/repo>` when access is available |
| GSD not initialized | `/gsd-onboard` in target repo (brownfield) or `/gsd-new-project` (greenfield) |

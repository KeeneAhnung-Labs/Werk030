---
name: gsd-bridge
description: Bridges GSD planning (.planning/ directory) into the SoulTech Factory pipeline. Reads GSD phase plans and converts outstanding tasks into factory spec cards. Use when the user says "/gsd-bridge", "read gsd plan", "convert gsd to factory cards", "what's planned in <repo>", or "sync gsd with factory".
---

# gsd-bridge — GSD ↔ SoulTech Factory bridge

GSD handles **planning** (phases, goals, decisions, numbered requirements in `.planning/`).  
Factory handles **execution** (spec cards, builds, QA, merge, launch).  
This skill bridges them.

## Usage

```
/gsd-bridge [<target-repo-path>]
```

If no path: check sibling repos for `.planning/` and ask which one.

---

## Flow (5 steps)

```
1 📖 Read     — parse STATE.md, ROADMAP.md, active phase PLAN.md
2 🔍 Triage   — find tasks not yet filed as GitHub issues  
3 📋 Propose  — show proposed factory spec cards (one per task)
4 ✅ Confirm  — ask which cards to create
5 🔗 File     — create via /soultech-spec; record sync in .planning/
```

---

## Step 1 · Read GSD planning

```bash
TARGET=<target-repo-path>

# Current state
cat "$TARGET/.planning/STATE.md" 2>/dev/null || echo "No STATE.md — run /gsd-onboard first"

# Active phase
ls "$TARGET/.planning/phases/" 2>/dev/null | sort | tail -5

# Find the active plan
find "$TARGET/.planning/phases" -name "*PLAN.md" 2>/dev/null | sort | tail -1
cat <that file>

# Requirements for REQ-xx IDs
cat "$TARGET/.planning/REQUIREMENTS.md" 2>/dev/null | head -60
```

**If no `.planning/`:** offer to run `/gsd-onboard` in the target repo to initialize GSD.

---

## Step 2 · Parse outstanding tasks

GSD plan format:
```markdown
## Wave 1

### Task 1.1 — Add user authentication
- [ ] Create login endpoint
- [ ] Add session handling
REQ-04, REQ-07
```

Extract task groups (Waves / Tasks) that have **unchecked** checkboxes `- [ ]`.  
Each incomplete task group → one candidate factory card with:
- `title`: the task heading
- `problem`: goal/context from the plan section  
- `expected_result`: the checklist items
- `req_ids`: referenced `REQ-xx` IDs (traceability)
- `lane`: infer — schema/auth/secrets → Red; new feature → Yellow; UI/text/tests → Green

---

## Step 3 · Cross-check with existing issues

```bash
GH_REPO=$(git -C "$TARGET" remote get-url origin | sed 's/.*github.com[:/]//' | sed 's/\.git$//')
gh issue list --repo "$GH_REPO" --label "lane:spec" --json number,title --limit 50
```

Filter out tasks that already have a matching open issue. Only surface genuinely new work.

---

## Step 4 · Propose spec cards

Show a table:

```
📋 Proposed factory cards from: <repo-name> / Phase <N>

  #  Title                              Lane    REQ refs
  1  Add user authentication            🟡      REQ-04, REQ-07
  2  Migrate database to new schema     🔴      REQ-12
  3  Update onboarding copy (es)        🟢      REQ-03

GSD phase goal: <goal from PLAN.md>
```

Then ask:
```
AskUserQuestion:
  question: "Create these as factory spec cards?"
  options:
    - Create all (Recommended)
    - Review and pick
    - Skip
```

---

## Step 5 · File cards + add to board

**5a. Create issues**

For each confirmed card, load the `soultech-spec` skill with GSD context pre-filled (problem, expected_result, brRef = REQ-xx IDs, repo URL).

Collect the created issue numbers: `#123`, `#124`, `#125`...

**5b. Add to factory board**

```bash
# Get factory board config
TARGET=<target-repo-path>
CONFIG=$(ls "$TARGET/.claude/factory-board/configs/"*.json 2>/dev/null | head -1)

if [ -n "$CONFIG" ]; then
  PROJECT_OWNER=$(jq -r '.project.owner' "$CONFIG")
  PROJECT_NUMBER=$(jq -r '.project.number' "$CONFIG")
  GH_REPO=$(jq -r '.target.repo' "$CONFIG")
  
  # Add each issue to the board
  for ISSUE_NUM in <created-issue-numbers>; do
    gh project item-add "$PROJECT_NUMBER" \
      --owner "$PROJECT_OWNER" \
      --url "https://github.com/$GH_REPO/issues/$ISSUE_NUM"
    echo "✓ Added #$ISSUE_NUM to board"
  done
else
  echo "⚠️  No factory board config found"
  echo "   Issues created but not added to board"
  echo "   Run: /factory-board onboard in $TARGET"
fi
```

**5c. Record sync**

Write `.planning/factory-sync.md` in the target repo:

```markdown
## Factory sync — <date>

Phase: <current phase>
Cards created: <N>
Issues: #<n1>, #<n2>, ...
Factory org: <slug>
Factory board: https://github.com/orgs/<owner>/projects/<number>
```

Commit: `git -C "$TARGET" add .planning/ && git -C "$TARGET" commit -m "gsd: factory sync [skip ci]"`

---

## Reverse direction (factory → GSD)

After factory builds and ships a task, mark it done in the GSD plan:

```bash
# Mark task complete in GSD plan
sed -i 's/- \[ \] <task title>/- [x] <task title>/' \
  "$TARGET/.planning/phases/<NN-PP>/<NN-PP>-PLAN.md"

# Add a learning entry
echo "- Factory completed: <task title> (<date>)" >> "$TARGET/.planning/LEARNINGS.md"

git -C "$TARGET" add .planning/ && \
git -C "$TARGET" commit -m "gsd: mark factory-completed tasks [skip ci]"
```

If all tasks in the phase are done `- [x]`, run `/gsd-progress` in the target repo to advance STATE.md to the next phase.

---

## Quick status (no card creation)

```bash
TARGET=<path>
echo "=== GSD STATE ===" && cat "$TARGET/.planning/STATE.md" 2>/dev/null
echo "=== ROADMAP ===" && grep -E "^##|^- \[" "$TARGET/.planning/ROADMAP.md" 2>/dev/null | head -20
echo "=== OPEN TASKS ===" && \
  find "$TARGET/.planning/phases" -name "*PLAN.md" 2>/dev/null | sort | tail -1 | \
  xargs grep -E "^###|^- \[ \]" 2>/dev/null | head -30
```

---

## Finding the factory root

```bash
FACTORY="${SOULTECH_FACTORY_DIR:-~/Consulting/SoulTech/soultech-factory}"
[ -d "$FACTORY/skills" ] && echo "✓ factory: $FACTORY" || echo "✗ factory not found"
```

## Error paths

| Situation | Action |
|---|---|
| No `.planning/` | Offer `/gsd-onboard` to initialize GSD in target repo |
| No PLAN.md for current phase | Offer `/gsd-plan-phase` |
| All tasks already have issues | Report "all tasks tracked — nothing to create" |
| REQ-xx IDs missing | Create cards anyway; note IDs are missing |
| gh not authenticated | `gh auth login` |

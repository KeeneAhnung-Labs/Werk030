# Onboard a product repo as a new org

> **For agents:** run each step in order. Each step has a verification command. Don't go to the
> next step until it passes. Stop and ask the factory owner for anything marked ⚠️.

---

## What this does

Installs the factory pipeline (guard hooks, skills and an org row in the factory DB) into one
product repo, so agents can write specs, build PRs and run factory crews against it without a server.

**Expected duration:** 10–15 minutes if the prerequisites are met.

The examples use org slug `acme`, display name `Acme` and repo `acme-web`. Replace them with yours.

```bash
FACTORY_DIR=<path to this factory repo>
TARGET=<path to the product repo>          # e.g. ../acme-web
SLUG=acme
NAME="Acme"
REPO_URL=https://github.com/<owner>/acme-web
```

---

## Prerequisites

### P1 — The product repo exists

```bash
git -C "$TARGET" rev-parse --show-toplevel && echo "✓ repo found" || echo "✗ wrong path"
```

### P2 — Build `factory` if needed

```bash
FACTORY_CLI="$FACTORY_DIR/factory-cli/target/debug/factory"
[ -x "$FACTORY_CLI" ] || (cd "$FACTORY_DIR/factory-cli" && cargo build -q)
"$FACTORY_CLI" --version && echo "✓ factory ready"
```

### P3 — Factory stack running

```bash
cd "$FACTORY_DIR" && docker compose exec -T postgres true && echo "✓ postgres up" \
  || echo "✗ run: cd $FACTORY_DIR && docker compose up -d"
```

---

## Step 1 — Check the delivery board config

```bash
ls "$TARGET"/.claude/factory-board/configs/ 2>/dev/null && echo "✓ board configured" || echo "⚠ board not set up"
```

If it isn't set up, open a Claude Code session in the product repo, run `/factory-board onboard`,
finish the wizard, then come back here.

---

## Step 2 — Adopt the factory pipeline

```bash
cd "$FACTORY_DIR"
FACTORY_DIR="$FACTORY_DIR" "$FACTORY_CLI" factory-adopt "$TARGET"
```

Or interactively: `/factory-adopt <path>` in a session in this repo.

**Verify:**

```bash
ls "$TARGET"/.claude/skills/factory-spec/SKILL.md && echo "✓ skills linked"
python3 -c "
import json, sys
d = json.load(open(sys.argv[1]))
assert 'PreToolUse' in d.get('hooks', {}), 'missing PreToolUse'
print('✓ guard hooks:', list(d['hooks']))
" "$TARGET/.claude/settings.json"
```

---

## Step 3 — Create the org in the factory DB

```bash
cd "$FACTORY_DIR"
bash scripts/factory-org-bootstrap.sh "$SLUG" "$NAME" --repo-url "$REPO_URL"
```

⚠️ If you have the GitHub App installation ID for the repo, add `--installation-id <id>`.
Without it the factory bot can't open PRs.

**Verify:**

```bash
docker compose exec -T postgres psql -U factory -d factory \
  -c "SELECT id, slug, name, created_at FROM orgs WHERE slug = '$SLUG';"
```

Expected: one row.

---

## Step 4 — Write the adopter context and repo profile

Agents need the repo's facts and rules: products, stack, default branch, verify commands, protected
paths, CI workflows, non-negotiable rules, and market and locale notes. Keep them in the **product
repo**, never in this factory repo:

```bash
mkdir -p "$TARGET/docs"
[ -f "$TARGET/docs/ADOPTER-CONTEXT.md" ] || cp "$FACTORY_DIR/docs/templates/ADOPTER-CONTEXT.md" "$TARGET/docs/ADOPTER-CONTEXT.md"
```

Fill in `docs/ADOPTER-CONTEXT.md`. `factory-rules`, `factory-build`, `factory-review` and
`factory-copy-review` read it. An optional profile skill
(`$TARGET/.claude/skills/<repo-profile>/SKILL.md`) can point to it.

⚠️ Confirm with the repo owner:

- [ ] Verify commands are correct for the current stack
- [ ] Default branch name
- [ ] CI workflows that exist in the repo
- [ ] Paths agents must never touch

---

## Step 5 — Dry-run a spec trigger

```bash
cd "$FACTORY_DIR"
bash scripts/factory-run-trigger.sh "$SLUG" spec --repo-url "$REPO_URL"
docker compose logs crews --tail=20 | grep -E "spec|run_id"
```

Expected: a log line showing the crew received the spec run.

---

## Step 6 — Slash commands load in the product repo

Open a Claude Code session **in the product repo** and check these load:

```
/factory-spec       → spec wizard
/factory-rules      → factory rules
/factory-build       → build lane
```

If one says "skill not found", re-run Step 2 and check the symlinks:
`ls "$TARGET"/.claude/skills/`.

---

## What works after this runbook

| Capability | Status |
|---|---|
| Guard hooks (secrets, path, literals, push) | ✅ active |
| Spec, launch and copy-review skills | ✅ active |
| Build, QA and review lanes | ✅ active |
| Org in factory DB | ✅ after Step 3 |
| Crew runs (spec/launch/marketing) | ✅ via `factory-run-trigger.sh` |
| Approval workflow | ✅ via `factory factory-approval list` / `decide`, or the console |
| Auto-PR by the GitHub App bot | ⚠️ needs the installation ID |
| Budget controls in the console | ⚠️ needs the console running |

---

## Trust ladder

| Step | Description |
|---|---|
| 1 | Repo profile skill exists |
| 2 | CI verified, verify commands confirmed |
| 3 | First spec run end to end, cards reviewed |
| 4 | First PR merged through the factory |

---

## Rollback

```bash
# Remove the linked factory skills (check the list first)
ls "$TARGET"/.claude/skills/
# Restore the settings backup factory-adopt wrote
ls "$TARGET"/.claude/settings.json.bak-* | sort | tail -1   # then cp it back over settings.json
# Remove the org row
cd "$FACTORY_DIR" && docker compose exec -T postgres psql -U factory -d factory \
  -c "DELETE FROM orgs WHERE slug = '$SLUG';"
```

# Tatú onboarding runbook

> **For agents:** execute each step in order. Each step has a verification command. Do not proceed to the next step until the verification passes. Stop and ask the CTO for anything marked ⚠️.

---

## What this does

Installs the SoulTech Factory pipeline (guard hooks + skills + org DB row) into the Tatú repo so agents can run specs, build PRs, and use factory crews without a VPS.

**Expected duration:** 10–15 minutes if prerequisites are met.

---

## Prerequisites

### P1 — Confirm tatu repo path

```bash
ls ~/Consulting/SoulTech/tatu/package.json 2>/dev/null && echo "✓ tatu found" || echo "✗ tatu not found — confirm path with CTO"
```

If not found, ask CTO for the correct path before continuing.

### P2 — Build stf if needed

```bash
STF=~/Consulting/SoulTech/soultech-factory/stf/target/debug/stf
if [ ! -f "$STF" ]; then
  echo "Building stf..."
  cd ~/Consulting/SoulTech/soultech-factory/stf && cargo build -q && cd -
fi
$STF --version 2>&1 | head -1 && echo "✓ stf ready"
```

### P3 — Factory stack running

```bash
docker exec soultech-factory-postgres-1 true 2>/dev/null && echo "✓ postgres up" || echo "✗ run: cd ~/Consulting/SoulTech/soultech-factory && docker compose up -d"
```

If postgres is not running, start it:
```bash
cd ~/Consulting/SoulTech/soultech-factory && docker compose up -d
# Wait ~15s, then re-verify
docker exec soultech-factory-postgres-1 true && echo "✓ up"
```

---

## Step 1 — Check if super-board is already set up in tatu

```bash
ls ~/Consulting/SoulTech/tatu/.claude/super-board/configs/ 2>/dev/null \
  && echo "✓ super-board configured" \
  || echo "⚠ super-board not set up"
```

**If super-board is NOT set up:** open a Claude Code session in the tatu repo and run:
```
/super-board onboard
```
Complete the 8-step wizard, then return to this runbook.

**If super-board IS set up:** continue to Step 2.

---

## Step 2 — Run factory-adopt wizard

```bash
cd ~/Consulting/SoulTech/soultech-factory
SOULTECH_FACTORY_DIR="$(pwd)" /factory-adopt ../tatu
```

Or using the CLI directly (non-interactive):
```bash
SOULTECH_FACTORY_DIR="$(pwd)" ./stf/target/debug/stf factory-adopt ../tatu
```

**Verify:**
```bash
# Skills linked?
ls ~/Consulting/SoulTech/tatu/.claude/skills/soultech-spec/SKILL.md && echo "✓ skills linked"

# Guard hooks present?
python3 -c "
import json
d = json.load(open(open('$HOME/Consulting/SoulTech/tatu/.claude/settings.json').name))
events = list(d.get('hooks', {}).keys())
assert 'PreToolUse' in events, 'missing PreToolUse'
print('✓ guard hooks:', events)
"
```

---

## Step 3 — Create the Tatú org in the factory DB

```bash
cd ~/Consulting/SoulTech/soultech-factory
bash scripts/factory-org-bootstrap.sh tatu "Tatú" \
  --repo-url "https://github.com/soultech-OS/tatu"
```

⚠️ **If you have the GitHub App installation ID** (get from CTO), include it:
```bash
bash scripts/factory-org-bootstrap.sh tatu "Tatú" \
  --repo-url "https://github.com/soultech-OS/tatu" \
  --installation-id <id>
```

**Verify:**
```bash
docker exec soultech-factory-postgres-1 psql -U stf -d soultech_factory \
  -c "SELECT id, slug, name, created_at FROM orgs WHERE slug = 'tatu';"
```

Expected: 1 row with `slug = tatu`.

---

## Step 4 — Verify the tatu skill profile

```bash
cat ~/Consulting/SoulTech/soultech-factory/skills/tatu/SKILL.md | head -20
```

Confirm with CTO:
- [ ] Verify commands are correct for the current stack
- [ ] Default branch name (`main` or `dev`?)
- [ ] Nitro migration status
- [ ] CI workflows that exist in the repo

Update `skills/tatu/SKILL.md` with confirmed values before running agents.

---

## Step 5 — Test a dry-run spec trigger

```bash
cd ~/Consulting/SoulTech/soultech-factory
bash scripts/factory-run-trigger.sh tatu spec \
  --repo-url "https://github.com/soultech-OS/tatu"
```

**Verify** crews received it:
```bash
docker logs soultech-factory-crews-1 --tail=20 2>&1 | grep -E "tatu|spec|run_id"
```

Expected: log line showing the spec run was received.

---

## Step 6 — Confirm slash commands work in tatu

Open a Claude Code session **in the tatu repo** and verify these commands load:

```
/soultech-spec       → should load the spec wizard
/soultech-rules      → should load factory rules for tatu
/super-build         → should load the build lane
```

If any command says "skill not found", check that Step 2 completed and the symlinks are intact:
```bash
ls ~/Consulting/SoulTech/tatu/.claude/skills/ | grep soultech
```

---

## What's working after this runbook

| Capability | Status |
|---|---|
| Guard hooks (secrets, path, literals, push) | ✅ active |
| `/soultech-spec` — spec wizard | ✅ active |
| `/soultech-launch` — launch content | ✅ active |
| `/soultech-copy-review` — copy review | ✅ active |
| `/super-build`, `/super-qa`, `/super-review` | ✅ active |
| Org in factory DB | ✅ after Step 3 |
| Crew runs (spec/launch/marketing) | ✅ via `factory-run-trigger.sh` |
| Approval workflow | ✅ via `/factory-approve` |
| Auto-PR by GitHub App bot | ⚠️ needs installation ID from CTO |
| Budget controls in console UI | ⚠️ needs console running (localhost:3000) |
| Production (VPS) | ⚠️ Phase 4.1 — blocked on Minga + AWS Bedrock |

---

## Trust ladder

| Step | Description | Status |
|---|---|---|
| 1 | Skill profile exists (`skills/tatu/SKILL.md`) | ✅ done |
| 2 | CI verified, verify commands confirmed | ⚠️ confirm with CTO |
| 3 | First spec run end-to-end, cards reviewed | after Step 5 |
| 4 | First PR merged via factory | needs GitHub App ID |

---

## Rollback

To undo factory adoption from tatu:
```bash
# Remove symlinked skills
rm -rf ~/Consulting/SoulTech/tatu/.claude/skills/soultech-* \
       ~/Consulting/SoulTech/tatu/.claude/skills/super-*

# Remove guard hooks from settings.json (restore backup)
ls ~/Consulting/SoulTech/tatu/.claude/settings.json.bak-* | sort | tail -1
# → restore: cp <that-file> ~/Consulting/SoulTech/tatu/.claude/settings.json

# Remove org from factory DB
docker exec soultech-factory-postgres-1 psql -U stf -d soultech_factory \
  -c "DELETE FROM orgs WHERE slug = 'tatu';"
```

#!/usr/bin/env bash
# Tests the step-0 migration in `factory factory-update`: an adopted repo with pre-Werk030 names
# (super-board state, soultech-*/super-* links, `stf hook` commands) keeps working, and the
# untouched originals land in .factory-archive/.
set -euo pipefail
cd "$(dirname "$0")/.."
FACTORY_ROOT="$(pwd)"
FACTORY_CLI="$FACTORY_ROOT/factory-cli/target/debug/factory"

fail() { echo "FAIL: $1" >&2; exit 1; }
pass() { echo "ok  — $1"; }

[ -x "$FACTORY_CLI" ] || (cd factory-cli && cargo build -q) || fail "cargo build failed"
update() { FACTORY_DIR="$FACTORY_ROOT" "$FACTORY_CLI" factory-update "$1" --no-pull "${@:2}"; }

# An adopted repo, then aged back to the old names.
T=$(mktemp -d)
FACTORY_DIR="$FACTORY_ROOT" "$FACTORY_CLI" factory-adopt "$T" >/dev/null 2>&1 || fail "adopt failed"
mkdir -p "$T/.claude/super-board/configs" "$T/docs/super-board/runs"
echo '{"lane":"super-build","path":".claude/super-board/configs/app.json"}' > "$T/.claude/super-board/configs/app.json"
echo '.claude/super-board/configs/app.json' > "$T/.claude/super-board/active"
echo 'run one' > "$T/docs/super-board/runs/r1.md"
ln -s "$FACTORY_ROOT/skills/soultech-spec" "$T/.agents/skills/soultech-spec"
ln -s ../../.agents/skills/soultech-spec "$T/.claude/skills/soultech-spec"
ln -s nowhere "$T/.agents/bin/super-board-card.sh"
ln -s nowhere "$T/.claude/skills/my-own-skill"
rm "$T/.claude/skills/factory-spec"
sed -i.bak 's/"factory hook /"stf hook /g' "$T/.claude/settings.json" && rm "$T/.claude/settings.json.bak"
grep -q '"stf hook ' "$T/.claude/settings.json" || fail "setup: no stf hook commands to migrate"

# 1 — dry run reports and changes nothing
OUT=$(update "$T" --dry-run 2>&1) || fail "dry run exited non-zero"
echo "$OUT" | grep -q '.claude/super-board → .claude/factory-board' || fail "dry run: state move not reported"
[ -d "$T/.claude/super-board" ] && [ ! -e "$T/.claude/factory-board" ] && [ ! -e "$T/.factory-archive" ] \
  || fail "dry run changed files"
[ -L "$T/.agents/skills/soultech-spec" ] || fail "dry run removed a link"
pass "dry run: reports, changes nothing"

# 2 — real run
update "$T" >/dev/null 2>&1 || fail "update exited non-zero"
grep -q '"lane":"factory-build"' "$T/.claude/factory-board/configs/app.json" || fail "config value not rewritten"
grep -q '.claude/factory-board/configs/app.json' "$T/.claude/factory-board/active" || fail "active pointer not rewritten"
[ -f "$T/docs/factory-board/runs/r1.md" ] || fail "docs state not copied"
pass "state: copied to factory-board paths, old names rewritten"

[ ! -e "$T/.claude/super-board" ] && [ ! -e "$T/docs/super-board" ] || fail "old state folders still in place"
grep -q 'super-build' "$T/.factory-archive/claude-super-board/configs/app.json" || fail "archive is not the untouched original"
[ -f "$T/.factory-archive/docs-super-board/runs/r1.md" ] || fail "docs original not archived"
pass "archive: originals kept untouched in .factory-archive/"

[ ! -L "$T/.agents/skills/soultech-spec" ] && [ ! -L "$T/.claude/skills/soultech-spec" ] \
  && [ ! -L "$T/.agents/bin/super-board-card.sh" ] || fail "broken legacy links still present"
[ -L "$T/.claude/skills/my-own-skill" ] || fail "removed a link that was not the factory's"
[ -e "$T/.claude/skills/factory-spec" ] || fail "host link for factory-spec not restored"
pass "links: dead legacy links removed, others kept, host links restored"

python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$T/.claude/settings.json" || fail "settings.json is not valid JSON"
! grep -q '"stf hook ' "$T/.claude/settings.json" || fail "stf hook commands remain"
grep -q '"factory hook ' "$T/.claude/settings.json" || fail "factory hook commands missing"
grep -q '"stf hook ' "$T/.factory-archive/claude-settings.json" || fail "settings backup missing"
pass "hooks: stf → factory, original settings archived"

# 3 — second run is a no-op for the migration
OUT=$(update "$T" 2>&1) || fail "second run exited non-zero"
! echo "$OUT" | grep -q 'Migrating old names' || fail "second run migrated again"
pass "idempotent: second run migrates nothing"

# 4 — both old and new state present: left alone, warned
T2=$(mktemp -d)
FACTORY_DIR="$FACTORY_ROOT" "$FACTORY_CLI" factory-adopt "$T2" >/dev/null 2>&1 || fail "adopt T2 failed"
mkdir -p "$T2/.claude/super-board" "$T2/.claude/factory-board"
OUT=$(update "$T2" 2>&1) || fail "conflict run exited non-zero"
echo "$OUT" | grep -q 'both exist' || fail "conflict not reported"
[ -d "$T2/.claude/super-board" ] && [ ! -e "$T2/.factory-archive/claude-super-board" ] || fail "conflict: old state moved"
pass "conflict: both folders left alone with a warning"

rm -rf "$T" "$T2"
echo
echo "test-factory-update-migrate.sh: all tests passed"

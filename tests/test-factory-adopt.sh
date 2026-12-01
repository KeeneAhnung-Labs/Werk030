#!/usr/bin/env bash
# Tests factory factory-adopt against a fresh target repo directory.
set -euo pipefail
cd "$(dirname "$0")/.."
FACTORY_ROOT="$(pwd)"
FACTORY_CLI="$FACTORY_ROOT/factory-cli/target/debug/factory"

fail() { echo "FAIL: $1" >&2; exit 1; }
pass() { echo "ok  — $1"; }

# Build factory if needed
if [ ! -f "$FACTORY_CLI" ]; then
  echo "Building factory..."
  (cd factory-cli && cargo build -q) || fail "cargo build failed"
fi

EXPECTED_SKILLS="$(cd skills && ls -d */ | tr -d /)"  # skill dirs only; skills/REVIEW.md is a doc
HOOK_EVENTS="PreToolUse PostToolUse"

# 1 — fresh empty dir: skills symlinked, settings.json created with hooks
T=$(mktemp -d)
FACTORY_DIR="$FACTORY_ROOT" "$FACTORY_CLI" factory-adopt "$T" >/dev/null 2>&1 \
  || fail "factory-adopt exited non-zero on fresh dir"

for s in $EXPECTED_SKILLS; do
  [ -L "$T/.claude/skills/$s" ] || fail "fresh: $s not symlinked"
  [ -e "$T/.claude/skills/$s" ] || fail "fresh: $s symlink is broken"
done
pass "fresh: all $(echo "$EXPECTED_SKILLS" | wc -w | tr -d ' ') skills symlinked"

for ev in $HOOK_EVENTS; do
  python3 -c "
import json, sys
d = json.load(open('$T/.claude/settings.json'))
hooks = d.get('hooks', {})
assert '$ev' in hooks, 'missing $ev'
" || fail "fresh: hook event $ev missing from settings.json"
done
pass "fresh: hook events present in settings.json"

# 2 — idempotent: running again adds no duplicate hooks
FACTORY_DIR="$FACTORY_ROOT" "$FACTORY_CLI" factory-adopt "$T" >/dev/null 2>&1 \
  || fail "second run exited non-zero"

HOOK_COUNT=$(python3 -c "
import json
d = json.load(open('$T/.claude/settings.json'))
count = sum(len(e.get('hooks',[])) for ev in d.get('hooks',{}).values() for e in ev)
print(count)
")
EXPECTED_COUNT=$(python3 -c "
import json
d = json.load(open('$FACTORY_ROOT/hooks/settings-lean-snippet.json'))
count = sum(len(e.get('hooks',[])) for ev in d.get('hooks',{}).values() for e in ev)
print(count)
")
[ "$HOOK_COUNT" -eq "$EXPECTED_COUNT" ] \
  || fail "idempotent: hook count $HOOK_COUNT != expected $EXPECTED_COUNT (duplicate hooks added?)"
pass "idempotent: second run does not duplicate hooks"

# 3 — dry-run: no files created
T2=$(mktemp -d)
FACTORY_DIR="$FACTORY_ROOT" "$FACTORY_CLI" factory-adopt "$T2" --dry-run >/dev/null 2>&1 \
  || fail "dry-run exited non-zero"
[ ! -d "$T2/.claude" ] || fail "dry-run: .claude dir was created (should not be)"
pass "dry-run: no files written"

# 4 — target doesn't exist: exits non-zero
FACTORY_DIR="$FACTORY_ROOT" "$FACTORY_CLI" factory-adopt /nonexistent/path 2>/dev/null \
  && fail "non-existent target: should exit non-zero" || true
pass "non-existent target: exits non-zero"

# 5 — auto-detect factory root from binary path (no env var)
T3=$(mktemp -d)
"$FACTORY_CLI" factory-adopt "$T3" >/dev/null 2>&1 \
  || fail "auto-detect: factory-adopt failed without FACTORY_DIR"
[ -L "$T3/.claude/skills/factory-spec" ] || fail "auto-detect: factory-spec not linked"
pass "auto-detect: factory root resolved from binary path"

rm -rf "$T" "$T2" "$T3"
echo ""
echo "test-factory-adopt.sh: all tests passed"

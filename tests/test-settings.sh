#!/usr/bin/env bash
# Tests factory-settings.py allow — onboard's Permissions step: print the diff,
# write only after approval, keep every existing key, add each rule once.
set -euo pipefail
cd "$(dirname "$0")"
S="$PWD/../scripts/factory-settings.py"
fail() { echo "FAIL: $1" >&2; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
F="$T/.claude/settings.json"; mkdir -p "$T/.claude"
echo '{"permissions":{"allow":["Bash(ls:*)"]},"model":"x"}' > "$F"

# 1 — --dry-run prints the diff and writes nothing.
OUT=$(python3 "$S" allow "$F" 'Bash(gh pr merge:*)' 'Bash(ls:*)' --dry-run)
[ "$OUT" = "+ Bash(gh pr merge:*)" ] || fail "dry run should list only the new rule, got: $OUT"
jq -e '.permissions.allow == ["Bash(ls:*)"]' "$F" >/dev/null || fail "dry run wrote the file"

# 2 — a real run adds once, keeps other keys, backs up; a second run is a no-op.
python3 "$S" allow "$F" 'Bash(gh pr merge:*)' >/dev/null
jq -e '.permissions.allow == ["Bash(ls:*)","Bash(gh pr merge:*)"] and .model == "x"' "$F" >/dev/null || fail "merge lost or duplicated: $(cat "$F")"
ls "$T/.claude" | grep -q '^settings.json.bak-' || fail "no backup before writing"
python3 "$S" allow "$F" 'Bash(gh pr merge:*)' | grep -q "already present" || fail "second run should change nothing"

# 3 — invalid JSON is left exactly as it was (exit 2); no file → created.
printf '{ nope' > "$F"; RC=0; python3 "$S" allow "$F" 'X' >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 2 ] && [ "$(cat "$F")" = "{ nope" ] || fail "invalid settings must be untouched (rc $RC)"
python3 "$S" allow "$T/new/settings.json" 'X' >/dev/null && jq -e '.permissions.allow == ["X"]' "$T/new/settings.json" >/dev/null || fail "a missing file should be created"

# 4 — hooks: an adopter's wrapped command for the same .claude/hooks/<script> counts as present,
#     so installing over it never wires a guard twice; a missing guard is still added.
H="$T/h/.claude/settings.json"; mkdir -p "$T/h/.claude"
cat > "$H" <<'EOF'
{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"f=\"$CLAUDE_PROJECT_DIR/.claude/hooks/guard-worktree-path.py\"; [ -f \"$f\" ] || exit 0; exec python3 \"$f\""}]}]}}
EOF
cat > "$T/snip.json" <<'EOF'
{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"python3 \"$CLAUDE_PROJECT_DIR\"/.claude/hooks/guard-worktree-path.py"},{"type":"command","command":"python3 \"$CLAUDE_PROJECT_DIR\"/.claude/hooks/guard-delete-outside.py"}]}]}}
EOF
python3 "$S" hooks "$H" "$T/snip.json" >/dev/null
N=$(jq '[.hooks.PreToolUse[].hooks[].command | select(test("guard-worktree-path"))] | length' "$H")
[ "$N" -eq 1 ] || fail "a wrapped guard-worktree-path must not be added again (found $N)"
jq -e '[.hooks.PreToolUse[].hooks[].command | select(test("guard-delete-outside"))] | length == 1' "$H" >/dev/null || fail "the missing guard should be added"

echo "PASS: test-settings.sh (4 scenarios)"

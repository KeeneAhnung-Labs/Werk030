#!/usr/bin/env bash
# Tests that Slack posting is opt-in per board (FBR-63): `factory notify` posts only when the
# active board config has notifications.slack: true, even with a token in the env. Offline:
# a stub curl records calls and answers ok.
set -euo pipefail
cd "$(dirname "$0")/.."
FACTORY_CLI="$PWD/factory-cli/target/release/factory"
[ -x "$FACTORY_CLI" ] || { echo "build factory first: cd factory-cli && cargo build --release" >&2; exit 1; }
fail() { echo "FAIL: $1" >&2; exit 1; }

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/bin"
cat > "$W/bin/curl" <<'SH'
#!/usr/bin/env bash
cat >/dev/null; echo call >> "$CURL_LOG"; echo '{"ok":true,"messages":[]}'
SH
chmod +x "$W/bin/curl"
export PATH="$W/bin:$PATH" CURL_LOG="$W/curl.log" FACTORY_SLACK_TOKEN=xoxb-test FACTORY_SLACK_CHANNEL=C0TEST
unset FACTORY_SLACK_ENV_CMD
R="$W/repo"; C="$R/.claude/factory-board/configs"; mkdir -p "$C"; git -C "$R" init -q
notify() { : > "$CURL_LOG"; (cd "$1" && "$FACTORY_CLI" notify --repo acme/shop --issue 1 "✓ check" 2>"$W/err"); }
calls() { wc -l < "$CURL_LOG" | tr -d ' '; }

notify "$R" || fail "no config: expected exit 0"
[ "$(calls)" = 0 ] || fail "no config: posted anyway"

echo '{"notifications":{"channel":"session"}}' > "$C/app.json"
notify "$R" || fail "key missing: expected exit 0"
[ "$(calls)" = 0 ] && grep -q "Slack is off" "$W/err" || fail "key missing: posted, or no skip line: $(cat "$W/err")"

echo '{"notifications":{"slack":false}}' > "$C/app.json"
notify "$R" && [ "$(calls)" = 0 ] || fail "slack false: posted with a token present"

echo '{"notifications":{"slack":true}}' > "$C/app.json"
notify "$R" || fail "slack true: exit non-zero: $(cat "$W/err")"
[ "$(calls)" = 2 ] || fail "slack true: expected history + post, got $(calls) calls"

# Two configs: the gitignored active pointer picks one. A worktree has no pointer of its own,
# so the main checkout's decides.
echo '{"notifications":{"slack":false}}' > "$C/admin.json"
echo admin > "$R/.claude/factory-board/active"
notify "$R" && [ "$(calls)" = 0 ] || fail "active pointer to a slack-off board: posted"
echo app > "$R/.claude/factory-board/active"
git -C "$R" add .claude/factory-board/configs && git -C "$R" -c user.name=t -c user.email=t@t.invalid commit -qm c
git -C "$R" worktree add -q "$W/lane" 2>/dev/null
notify "$W/lane" && [ "$(calls)" = 2 ] || fail "worktree: main checkout's active board not honoured"

# --dry-run prints the payload whatever the board says, and sends nothing.
echo admin > "$R/.claude/factory-board/active"
: > "$CURL_LOG"
out=$(cd "$R" && "$FACTORY_CLI" notify --dry-run --repo acme/shop --issue 1 hi)
grep -q '"channel":"C0TEST"' <<<"$out" && [ "$(calls)" = 0 ] || fail "dry run: $out"

echo "PASS: test-notify-opt-in.sh (7 scenarios)"

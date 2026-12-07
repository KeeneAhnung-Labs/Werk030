#!/usr/bin/env bash
# Tests `factory update <repo>`: it refreshes an installed repo through install.sh, its dry run
# writes nothing, and it never links absolute paths into the target. Offline: no pull.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
FACTORY_CLI="$ROOT/factory-cli/target/release/factory"
[ -x "$FACTORY_CLI" ] || { echo "build factory first: cd factory-cli && cargo build --release" >&2; exit 1; }
fail() { echo "FAIL: $1" >&2; exit 1; }
export FACTORY_NO_HELPERS=1   # offline: install.sh never reaches npx here
update() { "$FACTORY_CLI" update "$@" --no-pull --factory-dir "$ROOT"; }
tree_sum() { (cd "$1" && find . -path ./.git -prune -o -print0 | sort -z | xargs -0 ls -ld | shasum); }

T=$(mktemp -d); T2=$(mktemp -d); T3=$(mktemp -d); STUB=$(mktemp -d); trap 'rm -rf "$T" "$T2" "$T3" "$STUB"' EXIT
# A stand-in cargo: it records each build the update asks for and fails while $STUB/fail exists.
printf '#!/bin/sh\necho "$*" >> "%s/calls"\n[ ! -e "%s/fail" ]\n' "$STUB" "$STUB" > "$STUB/cargo"
chmod +x "$STUB/cargo"; export PATH="$STUB:$PATH"
bash install.sh "$T" >/dev/null 2>&1 || fail "fresh install failed"

# An install that has aged: a stale pack skill, an extra factory skill copied in by hand, a
# workflow added after it, and the team's own skill that must stay untouched.
echo old > "$T/.agents/skills/factory-board/SKILL.md"
cp -R skills/factory-spec "$T/.agents/skills/factory-spec"; echo old > "$T/.agents/skills/factory-spec/SKILL.md"
rm "$T/.agents/workflows/bug-finder.js"
mkdir -p "$T/.agents/skills/mine"; echo mine > "$T/.agents/skills/mine/SKILL.md"

before=$(tree_sum "$T")
out=$(update "$T" --dry-run 2>&1) || fail "dry run exited non-zero: $out"
[ "$(tree_sum "$T")" = "$before" ] || fail "dry run changed the target"
for want in "~ skills/factory-board" "~ skills/factory-spec" "+ workflows/bug-finder.js"; do
  grep -qF -- "$want" <<<"$out" || fail "dry run should list '$want': $out"
done
! grep -qE "mine|\.ruff_cache" <<<"$out" || fail "dry run must not list non-pack folders: $out"
[ ! -e "$STUB/calls" ] || fail "a dry run must not build"

# A build that fails stops the update before anything in the repo changes.
touch "$STUB/fail"; code=0; update "$T" >/dev/null 2>&1 || code=$?; rm "$STUB/fail"
[ "$code" -eq 1 ] && [ "$(tree_sum "$T")" = "$before" ] || fail "a failed build must leave the repo untouched (exit $code)"

update "$T" >/dev/null 2>&1 || fail "update exited non-zero"
grep -q -- "build --release --locked" "$STUB/calls" || fail "update must build the binary before installing it"
cmp -s skills/factory-board/SKILL.md "$T/.agents/skills/factory-board/SKILL.md" || fail "pack skill not refreshed"
cmp -s skills/factory-spec/SKILL.md "$T/.agents/skills/factory-spec/SKILL.md" || fail "extra factory skill not refreshed"
[ "$T/.claude/workflows/bug-finder.js" -ef workflows/bug-finder.js ] && fail "workflow linked into the factory repo"
cmp -s workflows/bug-finder.js "$T/.claude/workflows/bug-finder.js" || fail "new workflow not installed and linked"
[ "$(cat "$T/.agents/skills/mine/SKILL.md")" = mine ] || fail "the team's own skill was touched"
abs=$(find "$T" -type l -exec readlink {} \; | grep '^/' || true)
[ -z "$abs" ] || fail "absolute links in the target: $abs"
update "$T" --dry-run 2>&1 | grep -q "   0 to add or update" || fail "a second dry run should find nothing to do"

# A repo installed without guard hooks keeps that choice.
bash install.sh --no-hooks "$T2" >/dev/null 2>&1 || fail "no-hooks install failed"
update "$T2" >/dev/null 2>&1 || fail "update of a no-hooks install failed"
[ ! -e "$T2/.agents/hooks" ] || fail "update added guard hooks the repo had declined"

# A repo whose .agents holds only skills (npx skills add) gets the guard hooks on its first install.
mkdir -p "$T3/.agents/skills/tdd"; echo tdd > "$T3/.agents/skills/tdd/SKILL.md"
update "$T3" >/dev/null 2>&1 || fail "first install through update failed"
ls "$T3"/.agents/hooks/*.py >/dev/null 2>&1 || fail "first install through update skipped the guard hooks"

# A repo with nothing installed is refused with the install command to run.
E=$(mktemp -d); code=0; msg=$(update "$E" 2>&1) || code=$?; rmdir "$E"
[ "$code" -eq 64 ] && grep -q "install.sh" <<<"$msg" || fail "uninstalled repo: expected exit 64 naming install.sh, got $code: $msg"

# Hints about the team's own files are not repeated by an update of the same version.
printf '# Rules\n- mine\n' > "$T/CLAUDE.md"; printf '# AGENTS.md\n- mine\n' > "$T/AGENTS.md"
out=$(update "$T" 2>&1) || fail "update exited non-zero: $out"
! grep -qE "rule 17|holds its own rules" <<<"$out" || fail "an update must not repeat the file hints: $out"

# A shared settings file naming one machine's folder is reported, dry or real, without the path.
printf '{"env":{"NODE":"/home/someone/bin/node"}}\n' > "$T/.claude/settings.json"
for flag in --dry-run --no-pull; do
  out=$(update "$T" "$flag" 2>&1) || fail "update $flag exited non-zero: $out"
  grep -qF "settings.json: 1 line(s) name a path" <<<"$out" || fail "update $flag should report the machine path: $out"
  ! grep -qF "/home/someone" <<<"$out" || fail "the report must not print the path: $out"
done
git -C "$T" init -q; echo .claude/settings.json > "$T/.gitignore"
! update "$T" --dry-run 2>&1 | grep -qF "name a path" || fail "an ignored settings file is the machine's own"

echo "PASS: test-factory-update.sh (12 scenarios)"

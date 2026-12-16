#!/usr/bin/env bash
# Tests factory-merge-gate.sh — merge policy, migrations and head-bound approvals.
# Lock, readiness and head-guard scenarios (1-13) live in test-merge-gate.sh.
# ── Merge policy and migrations (14-25). Same origin and stub; STUB_META is the
#    `gh pr view --json labels,files,…` answer, STUB_DIFF the `gh pr diff` text.
set -euo pipefail
cd "$(dirname "$0")"
. ./merge-gate-lib.sh

# Required policy evidence: an unavailable diff must halt before migrations or merge.
head_setup
cfgset ".migrations = {allowed_envs: [\"staging\"], target_env: \"staging\", commands: {staging: \"touch $TMP/ran\"}}"
RC=0; FACTORY_GITHUB_RETRY_DELAY=0 STUB_DIFF_FAIL=1 STUB_OID="$SHA" STUB_META="$(meta "" supabase/migrations/1.sql)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 79 ] || fail "failed required diff must halt run (79), got $RC"
[ ! -f "$TMP/ran" ] || fail "no migration may run without policy evidence"
grep -q '^pr merge' "$GH_LOG" && fail "no merge may run without policy evidence"
[ "$(grep -c '^pr diff' "$GH_LOG")" -eq 3 ] || fail "exactly three failed read attempts"
teardown

# 14 — a money label: a human merges. Exit 7, the category is named, no merge.
head_setup
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 7 ] || fail "a money label should exit 7, got $RC"
echo "$OUT" | grep -q "^human-gate: money — label money" || fail "exit 7 must name the category, got: $OUT"
grep -q '^pr merge' "$GH_LOG" && fail "no merge may be attempted on a human-gated PR"
teardown

# 15 — an auth path, by glob; merge_policy.default human; a diff over auto_max_lines.
head_setup
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" src/auth/session.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "a path under **/auth/** should exit 7, got $RC"
cfgset '.merge_policy = {default: "human"}'
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "merge_policy.default human should exit 7, got $RC"
cfgset '.merge_policy = {default: "auto", auto_max_lines: 100}'
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts "" 400)" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 7 ] || fail "400 lines over auto_max_lines 100 should exit 7, got $RC"
echo "$OUT" | grep -q "human-gate: size" || fail "the size gate must say so, got: $OUT"
teardown

# 15b — the size cap defaults to 400 changed lines: 401 gates ("big PR"), 400
#       merges, and auto_max_lines 0 turns the cap off.
head_setup
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts "" 401)" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 7 ] || fail "401 lines over the default cap 400 should exit 7, got $RC"
echo "$OUT" | grep -q "human-gate: size — big PR — please review" || fail "the size gate must say big PR, got: $OUT"
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts "" 400)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "400 lines is at the default cap and should merge, got $RC"
cfgset '.merge_policy = {auto_max_lines: 0}'
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts "" 5000)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "auto_max_lines 0 should turn the size cap off, got $RC"
teardown

# 15d — a non-Claude host (config `host` only) merges by hand unless
#       merge_policy.default is "auto"; claude, no host and an explicit auto merge.
head_setup
for h in codex opencode; do
  cfgset ".host = \"$h\" | del(.merge_policy)"
  RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts)" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
  [ "$RC" -eq 7 ] || fail "host $h with no merge_policy.default should exit 7, got $RC"
  echo "$OUT" | grep -q "^human-gate: default — host $h: auto-merge not turned on" || fail "host $h gate must say why, got: $OUT"
done
grep -q '^pr merge' "$GH_LOG" && fail "no merge may run on a non-Claude host without auto"
cfgset '.host = "codex" | .merge_policy = {default: "auto"}'
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "host codex with merge_policy.default auto should merge, got $RC"
teardown
T15=$(mktemp -d); printf '%s' "$(meta "" src/x.ts)" > "$T15/m.json"
for c in '{"host":"claude"}' '{}' '{"host":"claude","merge_policy":{}}' '{"host":"opencode","merge_policy":{"default":"auto"}}'; do
  echo "$c" > "$T15/c.json"
  python3 ../scripts/factory-merge-policy.py --config "$T15/c.json" --meta "$T15/m.json" --diff /dev/null \
    | jq -e '.human == []' >/dev/null || fail "config $c should leave a small clean PR ungated"
done
for c in '{"host":"codex"}' '{"host":"opencode","merge_policy":{"auto_max_lines":0}}'; do
  echo "$c" > "$T15/c.json"
  python3 ../scripts/factory-merge-policy.py --config "$T15/c.json" --meta "$T15/m.json" --diff /dev/null \
    | jq -e '.human | length == 1 and .[0].category == "default"' >/dev/null \
    || fail "config $c should add one default human entry"
done
rm -rf "$T15"

# 15c — lockfiles, snapshots and generated files do not count toward the cap;
#       migration SQL is left out and reported separately; size_exclude is
#       configurable ([] counts everything).
head_setup
BIG=$(jq -cn '{labels: [], body: "", additions: 2300, deletions: 0, files: [
  {path: "src/x.ts", additions: 300, deletions: 0},
  {path: "package-lock.json", additions: 900, deletions: 0},
  {path: "src/__snapshots__/x.test.ts.snap", additions: 500, deletions: 0},
  {path: "src/api/__generated__/types.ts", additions: 400, deletions: 0},
  {path: "db/migrations/001_add.sql", additions: 200, deletions: 0}], changedFiles: 5}')
cfgset '.migrations = {allowed_envs: ["test"], target_env: "test", commands: {test: "true"}}'
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$BIG" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 7 ] || fail "a lockfile change should wait for a person, got $RC"
[ "$(echo "$OUT" | grep -c '^human-gate: ')" -eq 1 ] && echo "$OUT" | grep -q '^human-gate: dependencies' \
  || fail "300 counted lines (rest excluded) is under the cap; only the lockfile holds, got: $OUT"
cfgset '.merge_policy = {auto_max_lines: 250}'
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$BIG" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 7 ] || fail "300 counted lines over cap 250 should exit 7, got $RC"
echo "$OUT" | grep -q "300 changed lines > auto_max_lines 250 (+200 migration lines counted separately)" \
  || fail "size gate should count 300 and report migration lines separately, got: $OUT"
cfgset '.merge_policy = {size_exclude: []}'
RC=0; STUB_OID="$SHA" STUB_META="$BIG" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "size_exclude [] should count the lockfile and exit 7, got $RC"
teardown

# 16 — a destructive keyword counts in an ADDED line only. Deleting a DROP TABLE
#      is not adding one.
head_setup
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" db/x.sql)" STUB_DIFF='diff --git a/src/x.ts b/src/x.ts\n--- a/src/x.ts\n+++ b/src/x.ts\n@@ -0,0 +1 @@\n+DROP TABLE users;\n' gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "an added DROP TABLE should exit 7 (schema), got $RC"
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" db/x.sql | jq ' .additions=0 | .deletions=1')" STUB_DIFF='diff --git a/db/x.sql b/db/x.sql\n--- a/db/x.sql\n+++ b/db/x.sql\n@@ -1 +0,0 @@\n-DROP TABLE users;\n' gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "a removed DROP TABLE must not gate, got $RC"
teardown

# 16b — a stale UI label cannot approve a policy gate.
head_setup
RC=0; STUB_OID="$SHA" STUB_META="$(meta money,needs-you:done src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "a needs-you:done label alone must not authorize a policy bypass, got $RC"
teardown

# 16c — a trusted done confirms the request emitted for the exact current head.
# The request exists before the human comment; processing never binds old done
# to whatever head happens to exist now.
head_setup
export STUB_APPROVAL=1 STUB_COMMENTS="$TMP/comments.json"
echo '[[]]' > "$STUB_COMMENTS"
OUT=$(STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" 2>/dev/null || true)
REQUEST=$(echo "$OUT" | sed -n 's/^approval-request: //p')
[ -n "$REQUEST" ] || fail "a hold must emit a pinned request"
make_approval() {
  jq -n --argjson request "$REQUEST" '[[
    {id:1,body:("Reason tag: 🙋 needs you\napproval-request: " + ($request|tojson)),created_at:"2026-10-03T00:00:01Z",updated_at:"2026-10-03T00:00:01Z",user:{login:"owner",type:"User"}},
    {id:2,body:"done",created_at:"2026-10-03T00:00:02Z",updated_at:"2026-10-03T00:00:02Z",user:{login:"owner",type:"User"}}
  ]]' > "$STUB_COMMENTS"
}
make_approval
RC=0; STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "current trusted approval must merge, got $RC"
: > "$GH_LOG"
# A later code version cannot reuse the same human's done.
REQUEST=$(echo "$REQUEST" | jq '.head = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"')
make_approval
RC=0; STUB_OID="$SHA" STUB_META="$(meta money,needs-you:done src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "old-head approval must hold, got $RC"
grep -q '^pr merge' "$GH_LOG" && fail "old approval must never reach merge"
# Neither unreadable authority nor a newer human block can authorize.
REQUEST=$(echo "$REQUEST" | jq --arg head "$SHA" '.head=$head')
make_approval
RC=0; STUB_PERMISSION_FAIL=1 STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 79 ] || fail "unreadable authority must halt, got $RC"
rm -f "$FACTORY_GITHUB_HALT_FILE"  # next test starts a separate recovered run
jq '.[0] += [{id:3,body:"Reason tag: 🙋 new decision",created_at:"2026-10-03T00:00:03Z",updated_at:"2026-10-03T00:00:03Z",user:{login:"owner",type:"User"}}]' "$STUB_COMMENTS" > "$TMP/new.json"
mv "$TMP/new.json" "$STUB_COMMENTS"
RC=0; STUB_OID="$SHA" STUB_META="$(meta money,needs-you:done src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "new human block must revoke prior approval, got $RC"
# Verify takes time: a same-head body edit adds a new human step during it.
make_approval
export STUB_VERIFIED="$TMP/verified"
jq --arg cmd "touch $STUB_VERIFIED" '.verify_commands=[$cmd]' "$TMP/c.json" > "$TMP/new.json"
mv "$TMP/new.json" "$TMP/c.json"
RC=0; STUB_META_AFTER="$(meta money src/x.ts 'needs-you: run a new command')" STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 7 ] || fail "changed human steps during verify must revoke approval, got $RC"
grep -q '^pr merge' "$GH_LOG" && fail "stale approval after verification must not merge"
unset STUB_APPROVAL STUB_COMMENTS STUB_VERIFIED
teardown

# 16d — head-bound approval also covers a declared human-only command; label
# changes cannot grant it, and a later human request during verification revokes it.
head_setup
export STUB_APPROVAL=1 STUB_COMMENTS="$TMP/comments.json"
echo '[[]]' > "$STUB_COMMENTS"
OUT=$(STUB_OID="$SHA" STUB_META="$(meta '' src/x.ts 'needs-you: confirm live setting')" gate --expect-head "$SHA" 2>/dev/null || true)
REQUEST=$(echo "$OUT" | sed -n 's/^approval-request: //p')
make_approval
RC=0; STUB_OID="$SHA" STUB_META="$(meta '' src/x.ts 'needs-you: confirm live setting')" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "trusted confirmation of current human step must merge, got $RC"
: > "$GH_LOG"
cat > "$TMP/new-block.py" <<'NEWBLOCK'
import json, os
p=os.environ["STUB_COMMENTS"]
x=json.load(open(p))
x[0].append({"id":3,"body":"Reason tag: 🙋 a new human decision","created_at":"2026-10-03T00:00:03Z","updated_at":"2026-10-03T00:00:03Z","user":{"login":"owner","type":"User"}})
with open(p,"w") as f: json.dump(x,f)
NEWBLOCK
jq --arg cmd "python3 $TMP/new-block.py" '.verify_commands=[$cmd]' "$TMP/c.json" > "$TMP/new.json"
mv "$TMP/new.json" "$TMP/c.json"
RC=0; STUB_OID="$SHA" STUB_META="$(meta '' src/x.ts 'needs-you: confirm live setting')" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 8 ] || fail "a newer human request during verification must hold, got $RC"
grep -q '^pr merge' "$GH_LOG" && fail "revoked human approval must not reach merge"
unset STUB_APPROVAL STUB_COMMENTS
teardown

# 17 — custom categories replace the defaults: with always_human = {} a money
#      label merges.
head_setup
cfgset '.merge_policy = {always_human: {}}'
RC=0; STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "always_human {} should let a money label merge, got $RC"
teardown

# 17b — CI, lockfiles, guard config and weaker tests wait for a person even then.
head_setup
cfgset '.merge_policy = {default: "auto", always_human: {}}'
for held in infra:.github/workflows/ci.yml dependencies:bun.lock guards:.claude/factory-board/configs/app.json; do
  RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" "${held#*:}")" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
  [ "$RC" -eq 7 ] || fail "${held#*:} should wait for a person, got $RC"
  echo "$OUT" | grep -q "^human-gate: ${held%%:*} — path ${held#*:}" || fail "the hold must name ${held#*:}, got: $OUT"
  echo "$OUT" | grep -q '^approval-request: .*"second_person":true' || fail "a red hold must ask for another person, got: $OUT"
done
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" src/a.test.ts)" \
  STUB_DIFF='diff --git a/src/a.test.ts b/src/a.test.ts\n--- a/src/a.test.ts\n+++ b/src/a.test.ts\n@@ -0,0 +1 @@\n+it.skip("a", run)\n' \
  gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 7 ] || fail "a skipped test should wait for a person, got $RC"
echo "$OUT" | grep -q '^human-gate: tests — ' || fail "the skipped test must be named, got: $OUT"
grep -q '^pr merge' "$GH_LOG" && fail "no held change may merge"
teardown

# 18 — a migration whose target env is allowed: the gate runs the configured
#      command for each allowed env, then merges.
head_setup
cfgset ".migrations = {allowed_envs: [\"test\",\"staging\"], target_env: \"staging\",
        commands: {test: \"touch $TMP/ran-test\", staging: \"touch $TMP/ran-staging\"}}"
RC=0; STUB_OID="$SHA" STUB_META="$(meta "" supabase/migrations/001_add.sql)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "an allowed migration should merge, got $RC"
[ -f "$TMP/ran-test" ] && [ -f "$TMP/ran-staging" ] || fail "both allowed migrate commands should have run"
teardown

# 19 — the target env is NOT allowed (live): 🙋 exit 8 with the exact command,
#      no merge. The allowed env still ran, so the human has one step left.
head_setup
cfgset ".migrations = {allowed_envs: [\"staging\"], target_env: \"live\",
        commands: {staging: \"touch $TMP/ran-staging\", live: \"npm run db:migrate:live\"}}"
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" prisma/migrations/2026/migration.sql)" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 8 ] || fail "a migration for a disallowed env should exit 8, got $RC"
echo "$OUT" | grep -q "^needs-you: npm run db:migrate:live" || fail "exit 8 must print the exact command, got: $OUT"
[ -f "$TMP/ran-staging" ] || fail "the allowed env should still migrate"
grep -q '^pr merge' "$GH_LOG" && fail "no merge while a human step is open"
teardown

# 20 — a UI label cannot confirm that human-only steps ran.
head_setup
cfgset ".migrations = {allowed_envs: [\"staging\"], target_env: \"live\",
        commands: {staging: \"true\", live: \"npm run db:migrate:live\"}}"
RC=0; STUB_OID="$SHA" STUB_META="$(meta needs-you:done prisma/migrations/2026/migration.sql)" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 8 ] || fail "a needs-you:done label alone must not confirm human steps, got $RC"
teardown

# 21 — an allowed migrate command that FAILS is a needs-you, and needs-you:done
#      does not excuse a command that is failing right now.
head_setup
cfgset '.migrations = {allowed_envs: ["staging"], target_env: "staging", commands: {staging: "exit 3"}}'
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta needs-you:done drizzle/0001.sql)" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 8 ] || fail "a failing migrate command should exit 8, got $RC"
echo "$OUT" | grep -q "staging: failed in the merge gate" || fail "the failure must be named, got: $OUT"
teardown

# 22 — a human-only step declared in the PR body, on a PR with no migrations.
head_setup
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts 'Notes
needs-you: `npm run backfill -- --env live`')" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 8 ] || fail "a needs-you: line in the body should exit 8, got $RC"
echo "$OUT" | grep -q "^needs-you: npm run backfill -- --env live" || fail "the declared step must be printed, got: $OUT"
teardown

# 22b — the status block carries needs-you inside its alert (writing-standard.md § 2).
head_setup
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" src/x.ts '<!-- factory:status -->
> [!WARNING]
> 🛑 Blocked · needs you · Closes #7 · head `3f9c2a1`
> needs-you: `npm run backfill -- --env live`
<!-- /factory:status -->

<!-- factory:problem -->
## Problem
<!-- /factory:problem -->')" gate --expect-head "$SHA" 2>/dev/null) || RC=$?
[ "$RC" -eq 8 ] || fail "a needs-you line in the status alert should exit 8, got $RC"
echo "$OUT" | grep -q "^needs-you: npm run backfill -- --env live" || fail "the status-block step must be printed, got: $OUT"
teardown

# 23 — metadata the gate cannot read fails safe to a human (7), never to merge.
head_setup
RC=0; STUB_OID="$SHA" STUB_META='not json' gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 79 ] || fail "unreadable PR metadata should halt (79), got $RC"
teardown

# 24 — dry run: migrations are reported, never executed.
head_setup
cfgset ".migrations = {allowed_envs: [\"staging\"], target_env: \"staging\", commands: {staging: \"touch $TMP/ran\"}}"
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta "" supabase/migrations/1.sql)" gate --expect-head "$SHA" --dry-run 2>&1) || RC=$?
[ "$RC" -eq 0 ] || fail "a dry run should exit 0, got $RC"
[ ! -f "$TMP/ran" ] || fail "a dry run must not run a migrate command"
echo "$OUT" | grep -q "would migrate staging" || fail "a dry run should say what it would migrate, got: $OUT"
teardown

# 25 — the glob dialect: **/ spans zero or more directories; * stays in one segment.
P="../scripts/factory-merge-policy.py"
pol() { printf '%s' "$1" > "$T25/m.json"; python3 "$P" --config "$T25/c.json" --meta "$T25/m.json" --diff /dev/null; }
T25=$(mktemp -d); echo '{"base_branch":"staging","migrations":{"globs":["**/migrations/*.sql"]}}' > "$T25/c.json"
pol "$(meta "" migrations/1.sql)"          | jq -e '.migrations == ["migrations/1.sql"]' >/dev/null || fail "**/ should match zero directories"
pol "$(meta "" a/b/migrations/1.sql)"      | jq -e '.migrations | length == 1' >/dev/null || fail "**/ should match nested directories"
pol "$(meta "" migrations/old/1.sql)"      | jq -e '.migrations | length == 0' >/dev/null || fail "* must not cross a /"
rm -rf "$T25"

# Dry-run also reports missing verification before querying or merging a PR.
head_setup
jq '.verify_commands = ["", " "]' "$TMP/c.json" > "$TMP/invalid.json"
RC=0; STUB_OID="$SHA" "$GATE" --config "$TMP/invalid.json" --pr 1 --dry-run >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 9 ] || fail "dry-run must expose missing verification as setup, got $RC"
[ ! -s "$GH_LOG" ] || fail "unready setup must not call GitHub"
teardown

# A real configured command still runs; a failed project check blocks the merge.
head_setup
jq --arg c "! git merge-base --is-ancestor $SHA HEAD" '.verify_commands = ["", " ", $c]' "$TMP/c.json" > "$TMP/failing.json"
RC=0; STUB_OID="$SHA" "$GATE" --config "$TMP/failing.json" --pr 1 --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 2 ] || fail "failed configured project check must exit 2, got $RC"
grep -q '^pr merge' "$GH_LOG" && fail "failed check must not merge"
teardown

echo "PASS: test-merge-gate-policy.sh (policy, migration and approval scenarios)"

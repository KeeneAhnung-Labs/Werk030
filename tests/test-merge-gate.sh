#!/usr/bin/env bash
# Tests factory-merge-gate.sh — the merge mutex and the freshness gate.
# Scenarios 1-7 stop at or before the first `gh pr view`. Scenarios 8-13 run past
# it against a local bare `origin` and a `gh` stub on PATH, to pin the head guard.
#
# The gate exists because `mergeable: CLEAN` was trusted twice on 2026-08-20 and
# was wrong both times: the text did not conflict, but a shared interface had
# grown on the base since the branch was tested, so the merge would have turned
# the base branch red. These tests pin the two properties that prevent it — one
# merge at a time, and the proof happens under the lock.
# Policy, migration and approval scenarios (14-25): test-merge-gate-policy.sh.
set -euo pipefail
cd "$(dirname "$0")"
. ./merge-gate-lib.sh

# 1 — a held, fresh lock makes a second caller wait and then give up with 4.
#     Exit 4 is distinct on purpose: "someone else is merging" is not the same
#     answer as "this branch is broken", and the caller routes them differently.
setup
mkdir -p "$LOCK"; date +%s > "$LOCK/at"
RC=0; "$GATE" --config "$TMP/c.json" --pr 1 --lock-timeout 6 --stale-after 9999 >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 4 ] || fail "a contended fresh lock should exit 4, got $RC"
[ -d "$LOCK" ] || fail "the loser must not delete the winner's lock"
teardown

# 2 — a lock older than --stale-after is reaped. A process that died holding it
#     would otherwise wedge every future merge on the board.
setup
mkdir -p "$LOCK"; echo $(( $(date +%s) - 99999 )) > "$LOCK/at"
OUT=$("$GATE" --config "$TMP/c.json" --pr 1 --lock-timeout 6 --stale-after 60 2>&1 || true)
echo "$OUT" | grep -q "reaping a lock abandoned" || fail "an abandoned lock should be reaped, got: $OUT"
teardown

# 3 — THE REGRESSION THIS FILE EXISTS FOR. --lock-timeout and --stale-after must
#     be independent. A caller willing to wait 20 minutes must NOT thereby decide
#     that a 20-minute-old lock is dead: that reaps the very merge it is queued
#     behind. With them collapsed into one number (the first implementation), a
#     lock aged just past the wait window was stolen.
setup
mkdir -p "$LOCK"; echo $(( $(date +%s) - 30 )) > "$LOCK/at"
OUT=$("$GATE" --config "$TMP/c.json" --pr 1 --lock-timeout 6 --stale-after 9999 2>&1 || true)
echo "$OUT" | grep -q "reaping" && fail "a 30s-old lock must survive a 6s waiter with stale-after 9999"
echo "$OUT" | grep -q "could not take the merge lock" || fail "the waiter should time out politely, got: $OUT"
teardown

# 4 — the default stale-after has an absolute floor, not just a multiple of the
#     wait. An impatient caller must not be able to reap by being impatient: with
#     only a 3x multiple, `--lock-timeout 6` outlived its own 18s threshold inside
#     the polling loop and stole a live lock.
setup
mkdir -p "$LOCK"; echo $(( $(date +%s) - 60 )) > "$LOCK/at"
OUT=$("$GATE" --config "$TMP/c.json" --pr 1 --lock-timeout 6 2>&1 || true)
echo "$OUT" | grep -q "reaping" && fail "a 60s-old lock must survive an impatient waiter (floor is 1800s)"
echo "$OUT" | grep -q "could not take the merge lock" || fail "the impatient waiter should time out, got: $OUT"
teardown

# 5 — missing verification is a setup halt, not permission to merge.
for commands in '[]' '["", " ", "\t\n"]' '["\u0000"]' '["git\u0000 diff --check"]'; do
  setup "$commands"
  RC=0; OUT=$("$GATE" --config "$TMP/c.json" --pr 1 --lock-timeout 6 2>&1) || RC=$?
  [ "$RC" -eq 9 ] || fail "unusable verification must exit 9, got $RC: $OUT"
  echo "$OUT" | grep -q 'verification-readiness' || fail "must name the setup problem"
  echo "$OUT" | grep -q 'verify_commands' || fail "must name the setting to repair"
  [ ! -d "$LOCK" ] || fail "readiness failure must not acquire the merge lock"
  [ ! -f "$TMP/halt.json" ] || fail "readiness failure must not attempt GitHub reads"
  teardown
done
setup
jq 'del(.verify_commands)' "$TMP/c.json" > "$TMP/missing.json"
RC=0; "$GATE" --config "$TMP/missing.json" --pr 1 >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 9 ] || fail "missing verification must exit 9, got $RC"
teardown

# 6 — the lock is released on every exit path, including the failures above.
#     A gate that strands its own lock wedges the board it was written to protect.
setup
OUT=$("$GATE" --config "$TMP/c.json" --pr 1 --lock-timeout 6 2>&1 || true)
[ ! -d "$LOCK" ] || fail "the lock must be released on exit, even when the run fails"
teardown

# 7 — usage errors are distinct from operational ones, so a caller never reads a
#     typo as "the branch is broken".
setup
RC=0; "$GATE" --config "$TMP/c.json" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 64 ] || fail "a missing --pr should exit 64, got $RC"
RC=0; "$GATE" --config /nope/nope.json --pr 1 >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 66 ] || fail "a missing config should exit 66, got $RC"
teardown

# 8 — head moved after review: the reviewed sha no longer matches the PR head.
#     Exit 6, and no merge is attempted on evidence gathered for another commit.
head_setup
RC=0; STUB_OID="$SHA" gate --expect-head deadbeef >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 6 ] || fail "a moved head should exit 6, got $RC"
grep -q '^pr merge' "$GH_LOG" && fail "no merge may be attempted when the head moved"
teardown

# 9 — head unchanged: merge pins the reviewed commit with --match-head-commit.
head_setup
RC=0; STUB_OID="$SHA" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "a matching head should merge (exit 0), got $RC"
grep -q -- "--match-head-commit $SHA" "$GH_LOG" || fail "merge must pass --match-head-commit $SHA, got: $(cat "$GH_LOG")"
teardown

# 9b — the squash message: --subject and --body-file reach `gh pr merge` (writing standard).
head_setup
printf -- '- 413 shows the size message\nCloses #1\n' > "$TMP/msg.md"
RC=0; STUB_OID="$SHA" gate --expect-head "$SHA" --subject "🐛 [fix] receipts: show a size error" --body-file "$TMP/msg.md" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "a merge with a subject should exit 0, got $RC"
grep -q -- "--subject 🐛 \[fix\] receipts: show a size error" "$GH_LOG" || fail "merge must pass --subject, got: $(cat "$GH_LOG")"
grep -q -- "--body-file $TMP/msg.md" "$GH_LOG" || fail "merge must pass --body-file, got: $(cat "$GH_LOG")"
RC=0; STUB_OID="$SHA" gate --expect-head "$SHA" --body-file /nope.md >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 66 ] || fail "an unreadable --body-file should exit 66, got $RC"
teardown

# 10 — a push lands during verification: GitHub refuses the pinned merge and the
#      head has moved, so this is void evidence (6), not branch protection (3).
head_setup
RC=0; STUB_OID="$SHA" STUB_OID_AFTER=cafef00dcafef00dcafef00dcafef00dcafef00d STUB_MERGE_RC=1 gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 6 ] || fail "a head that moved mid-gate should exit 6, got $RC"
teardown

# 11 — same refusal with the head unchanged is still GitHub saying no (3).
head_setup
RC=0; STUB_OID="$SHA" STUB_MERGE_RC=1 gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 79 ] || fail "unconfirmed merge must pause for reconciliation, got $RC"
teardown

# A lost merge response is reconciled, never blindly repeated.
head_setup
RC=0; STUB_OID="$SHA" STUB_STATE_AFTER=MERGED STUB_MERGE_RC=1 gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "GitHub-confirmed lost merge response must report merged"
[ "$(grep -c '^pr merge' "$GH_LOG")" -eq 1 ] || fail "merge mutation must only run once"
teardown
head_setup
RC=0; STUB_OID="$SHA" STUB_STATE_FAIL=1 STUB_MERGE_RC=1 gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 79 ] || fail "unreadable merge outcome must halt"
[ "$(grep -c '^pr merge' "$GH_LOG")" -eq 1 ] || fail "unknown merge outcome must not replay mutation"
teardown

# 12 — post-merge cleanup: when the cleanup-wt hook is installed the gate runs it with
#      --post-merge --base <base> after a merge, and its failure never fails the
#      merge that already happened.
head_setup
mkdir -p "$TMP/.claude/hooks"
printf 'import sys\nopen("%s/cleanup.args","w").write(" ".join(sys.argv[1:]))\nsys.exit(1)\n' "$TMP" \
  > "$TMP/.claude/hooks/cleanup-wt.py"
RC=0; STUB_OID="$SHA" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 0 ] || fail "a failing cleanup must not fail the merge, got $RC"
grep -q -- "--post-merge --base staging" "$TMP/cleanup.args" 2>/dev/null \
  || fail "cleanup-wt should run with --post-merge --base staging, got: $(cat "$TMP/cleanup.args" 2>/dev/null)"
teardown

# 13 — a refused merge never cleans up. (Scenario 9 is the no-cleanup-wt path.)
head_setup
mkdir -p "$TMP/.claude/hooks"
printf 'open("%s/cleanup.ran","w")\n' "$TMP" > "$TMP/.claude/hooks/cleanup-wt.py"
RC=0; STUB_OID="$SHA" STUB_MERGE_RC=1 gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 79 ] || fail "an unconfirmed merge should halt, got $RC"
[ ! -f "$TMP/cleanup.ran" ] || fail "cleanup must not run when the merge was refused"
teardown

# 26 — a verify command that prints more than a pipe holds still finishes: a hang here would keep
#      the merge lock. perl's alarm stands in for `timeout`, which macOS lacks.
NOISE='head -c 300000 /dev/zero | tr "\0" x; echo'
verify_only() { jq --arg c "$1" '.verify_commands = [$c]' "$TMP/c.json" > "$TMP/c2.json" && mv "$TMP/c2.json" "$TMP/c.json"; }
timed_gate() { STUB_OID="$SHA" perl -e 'alarm 60; exec @ARGV' "$GATE" --config "$TMP/c.json" --pr 1 --expect-head "$SHA" 2>&1; }
head_setup
verify_only "$NOISE"
RC=0; timed_gate >/dev/null || RC=$?
[ "$RC" -eq 0 ] || fail "a noisy verify command must finish and merge, got $RC"
WITH_PR="git merge-base --is-ancestor $SHA HEAD"  # true only where the PR is merged in
verify_only "$WITH_PR || exit 0; $NOISE; echo THE-LAST-LINE >&2; false"
RC=0; OUT=$(timed_gate) || RC=$?
[ "$RC" -eq 2 ] || fail "a noisy failing command should exit 2, got $RC"
case "$OUT" in *THE-LAST-LINE*) ;; *) fail "the failure must show the end of the command's output" ;; esac
teardown

# land: someone else merges into the base while the gate verifies (another machine, or by hand).
land_setup() {
  head_setup
  git -C "$TMP" config user.email t@t; git -C "$TMP" config user.name t
  git clone -q -b staging "$ORIGIN" "$TMP/other"
  cat > "$TMP/land.sh" <<LAND
cd "$TMP/other" && echo x >> breaker.txt && git add . \
  && git -c user.email=t@t -c user.name=t commit -qm land && git push -q origin staging
LAND
  WITH_PR="git merge-base --is-ancestor $SHA HEAD"
}

# 27 — the base moves during verify, and the PR breaks on the new base: caught, not merged.
land_setup
verify_only "[ -e $TMP/moved ] || { touch $TMP/moved; sh $TMP/land.sh; }; ! { test -e breaker.txt && $WITH_PR; }"
RC=0; OUT=$(timed_gate) || RC=$?
[ "$RC" -eq 2 ] || fail "a PR that breaks on the moved base should exit 2, got $RC: $OUT"
grep -q '^pr merge' "$GH_LOG" && fail "no merge on a base that was never verified"
# 27b — still green on the new base: merged, after a second proof.
teardown; land_setup
verify_only "echo run >> $TMP/runs; [ -e $TMP/moved ] || { touch $TMP/moved; sh $TMP/land.sh; }"
RC=0; OUT=$(timed_gate) || RC=$?
[ "$RC" -eq 0 ] || fail "a PR that is green on the moved base should merge, got $RC: $OUT"
[ "$(wc -l < "$TMP/runs")" -eq 2 ] || fail "a moved base must be verified again"
# 27c — a base that moves every time never merges unproven; the next wave retries.
teardown; land_setup
verify_only "sh $TMP/land.sh"
RC=0; OUT=$(timed_gate) || RC=$?
[ "$RC" -eq 4 ] || fail "a base that keeps moving should exit 4, got $RC: $OUT"
grep -q '^pr merge' "$GH_LOG" && fail "no merge while the base keeps moving"
teardown

# 28 — a base that can't be fetched halts: an old local copy proves nothing.
head_setup
git -C "$TMP" remote set-url origin "$TMP/gone.git"
RC=0; STUB_OID="$SHA" gate --expect-head "$SHA" >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 79 ] || fail "an unreachable base should halt (79), got $RC"
grep -q '^pr merge' "$GH_LOG" && fail "no merge on an old copy of the base"
teardown

# 29 — a command that fails once and then passes is flaky, not a stale branch.
head_setup
verify_only "[ -e $TMP/flaked ] || { touch $TMP/flaked; false; }"
RC=0; OUT=$(timed_gate) || RC=$?
[ "$RC" -eq 0 ] || fail "a flaky command should not stop the merge, got $RC: $OUT"
case "$OUT" in *FLAKY*) ;; *) fail "a flaky command must be named, got: $OUT" ;; esac
teardown

# 30 — a command that fails on the base too: a person fixes the base; the PR is not bounced.
head_setup
verify_only "false"
RC=0; OUT=$(timed_gate) || RC=$?
[ "$RC" -eq 8 ] || fail "a broken base should exit 8, got $RC: $OUT"
case "$OUT" in *"needs-you: fix staging first: \`false\` fails there without this PR"*) ;; *) fail "the broken base must be named, got: $OUT" ;; esac
case "$OUT" in *"approval-request: "*) ;; *) fail "a broken base needs a request, or done can't resume the card" ;; esac
[ -z "$(git -C "$TMP" worktree list --porcelain | grep factory-merge-)" ] || fail "scratch worktrees must be removed"
teardown

echo "PASS: test-merge-gate.sh (lock, readiness and head-guard scenarios)"

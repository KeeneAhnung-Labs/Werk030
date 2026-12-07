#!/usr/bin/env bash
# Tests the layout install.sh leaves behind: factory and its helpers in .agents/bin/, linked from
# .claude/bin/, inside a repo that has a scripts/ folder of its own. `gh` is a stub; no network.
set -euo pipefail
cd "$(dirname "$0")"
. ./merge-gate-lib.sh
KIT=$(cd .. && pwd)
[ -x "$KIT/factory-cli/target/release/factory" ] || fail "build factory first: cd factory-cli && cargo build --release"
unset FACTORY_CLI FACTORY_GITHUB_READ_STRICT

install_into() {
  bash "$KIT/install.sh" --no-hooks --no-helpers "$1" >/dev/null
  mkdir -p "$1/scripts"
  BIN="$1/.claude/bin"
}
# $1 = the request a human answers `done` to
approved_comments() {
  jq -n --arg request "$1" '[[
    {id:1,body:("Reason tag: 🙋 needs you\napproval-request: " + $request),created_at:"2026-10-03T00:00:01Z",updated_at:"2026-10-03T00:00:01Z",user:{login:"owner",type:"User"}},
    {id:2,body:"done",created_at:"2026-10-03T00:00:02Z",updated_at:"2026-10-03T00:00:02Z",user:{login:"owner",type:"User"}}
  ]]'
}

# 1 — the merge gate finds the helpers beside the binary, so it asks for approval and sees `done`.
head_setup
install_into "$TMP"; GATE="$BIN/factory-merge-gate.sh"
export STUB_APPROVAL=1 STUB_COMMENTS="$TMP/comments.json"
echo '[[]]' > "$STUB_COMMENTS"
OUT=$(STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" 2>/dev/null || true)
REQUEST=$(echo "$OUT" | sed -n 's/^approval-request: //p')
[ -n "$REQUEST" ] || fail "an installed gate must emit an approval request, got: $OUT"
approved_comments "$REQUEST" > "$STUB_COMMENTS"
RC=0; OUT=$(STUB_OID="$SHA" STUB_META="$(meta money src/x.ts)" gate --expect-head "$SHA" 2>&1) || RC=$?
[ "$RC" -eq 0 ] || fail "an installed gate must accept a trusted done, got $RC: $OUT"
grep -q '^pr merge' "$GH_LOG" || fail "an approved PR must be merged"
unset STUB_APPROVAL STUB_COMMENTS
teardown

# 2 — wave-plan plans from --config alone: board with assignees, graph, approval state.
setup
install_into "$TMP"
export FX="$TMP/fx" HEAD40=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
mkdir -p "$FX"
cat > "$TMP/bin/gh" <<'STUB'
#!/usr/bin/env bash
case "$*" in
  *'projectV2(number'*) cat "$FX/board.json" ;;
  *'issues(states:OPEN'*) cat "$FX/issues.json" ;;
  *closingIssuesReferences*)
    jq -n --arg head "$HEAD40" '[{data:{repository:{defaultBranchRef:{name:"main"},pullRequest:{headRefOid:$head,state:"OPEN",baseRefName:"main",body:"",closingIssuesReferences:{pageInfo:{hasNextPage:false,endCursor:null},nodes:[{number:3,repository:{nameWithOwner:"o/r"}}]}}}}}]' ;;
  *issues/3/comments*) [ -z "${COMMENTS_FAIL:-}" ] || exit 1; cat "$FX/comments.json" ;;
  *issues/7/comments*) echo '[[]]' ;;
  *collaborators/owner/permission*) echo '{"permission":"admin"}' ;;
  'issue view 12 --json number,title,body') echo '{"number":12,"title":"t","body":""}' ;;
  'issue view 12 --json labels') echo '{"labels":[]}' ;;
  *) exit 1 ;;
esac
STUB
jq -n '
  def card($n; $status; $who): {id:"I\($n)", fieldValueByName:{name:$status},
    content:{__typename:"Issue", number:$n, title:"card \($n)", assignees:{nodes:$who}, labels:{nodes:[]}}};
  [{data:{repositoryOwner:{projectV2:{items:{totalCount:3, pageInfo:{hasNextPage:false,endCursor:null},
    nodes:[card(1;"Ready";[]), card(2;"Ready";[{login:"bot"}]), card(3;"Blocked";[])]}}}}}]' > "$FX/board.json"
jq -n '
  def issue($n; $comments): {number:$n, title:"card \($n)", body:"## Blocked by\n- None.", state:"OPEN",
    labels:{nodes:[]}, comments:{nodes:$comments}};
  [{data:{repository:{issues:{pageInfo:{hasNextPage:false,endCursor:null},
    nodes:[issue(1;[]), issue(2;[]), issue(3;[{body:"Reason tag: 🙋 needs you\nblocked-by: -"}])]}}}}]' > "$FX/issues.json"
approved_comments "$(jq -cn --arg head "$HEAD40" '{repo:"o/r",pr:7,head:$head,scope:("b" * 64)}')" > "$FX/comments.json"
echo '{"project":{"owner":"o","number":5},"repo":{"remote":"https://github.com/o/r.git"},"verify_commands":["true"]}' > "$TMP/c.json"
plan() { (cd "$TMP" && "$BIN/factory-wave-plan.sh" --config "$TMP/c.json" "$@"); }

OUT=$(plan)
echo "$OUT" | jq -e '[.cards[].number] == [1]' >/dev/null || fail "live plan must pick the free, unclaimed card: $OUT"
echo "$OUT" | jq -e '[.resume[].number] == [3]' >/dev/null || fail "an approved card must be resumed: $OUT"

RC=0; OUT=$(COMMENTS_FAIL=1 plan 2>/dev/null) || RC=$?
[ "$RC" -eq 79 ] && [ -z "$OUT" ] || fail "an unreadable approval must halt with no plan, got $RC: $OUT"
rm -f "$FACTORY_GITHUB_HALT_FILE"
RC=0; plan --items >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 64 ] || fail "--items without a file must not turn into a live read, got $RC"
cp "$FX/board.json" "$FX/full.json"
jq '.[0].data.repositoryOwner.projectV2.items.totalCount = 4' "$FX/full.json" > "$FX/board.json"
RC=0; OUT=$(plan 2>/dev/null) || RC=$?
[ "$RC" -eq 69 ] && [ -z "$OUT" ] || fail "a short board must not be planned, got $RC: $OUT"
jq '.verify_commands = []' "$TMP/c.json" > "$TMP/c2.json"
RC=0; (cd "$TMP" && "$BIN/factory-wave-plan.sh" --config "$TMP/c2.json") >/dev/null 2>&1 || RC=$?
[ "$RC" -eq 9 ] || fail "the readiness check must run in an installed repo, got $RC"

# 3 — the sourced guard finds the binary installed beside it.
RC=0; OUT=$(cd "$TMP" && bash -c '. "$1"; factory_gh_halt_check' _ "$BIN/factory-gh-guard.sh" 2>&1) || RC=$?
[ "$RC" -eq 0 ] || fail "the installed guard must find factory, got $RC: $OUT"

# 4 — skills-ready runs in place, so --hydrate has the reader beside it. The empty TMPDIR matters:
#     an earlier approval check leaves a copy of the reader there that would hide the fault.
mkdir -p "$TMP/tmp"
RC=0; OUT=$(echo '[{"number":12,"status":"Ready"}]' | TMPDIR="$TMP/tmp" python3 "$BIN/factory-skills-ready.py" --root "$TMP" --home "$TMP/home" --host claude --cards - --hydrate 2>"$TMP/err") || RC=$?
echo "$OUT" | jq -e 'has("ready")' >/dev/null 2>&1 || fail "--hydrate must report readiness, got $RC: $OUT $(cat "$TMP/err")"
teardown

echo "PASS: test-installed-layout.sh"

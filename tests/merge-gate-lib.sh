# Sourced by test-merge-gate.sh and test-merge-gate-policy.sh (cwd = tests/):
# the temp board, the gh stub on a local bare origin, and the policy helpers.
# Not named test-*.sh, so run-safety.sh does not run it as a suite.
GATE="../scripts/factory-merge-gate.sh"

fail() { echo "FAIL: $1" >&2; exit 1; }

setup() {  # $1 = verify_commands JSON array
  TMP=$(mktemp -d)
  export FACTORY_GITHUB_HALT_FILE="$TMP/halt.json" FACTORY_GITHUB_RETRY_DELAY=0
  mkdir -p "$TMP/bin"
  printf '#!/usr/bin/env bash\nexit 1\n' > "$TMP/bin/gh"
  chmod +x "$TMP/bin/gh"
  export PATH="$TMP/bin:$PATH"
  mkdir -p "$TMP/.claude/factory-board/inflight"
  printf '{"base_branch":"staging","repo":{"path":"%s","remote":"https://github.com/x/y.git"},"verify_commands":%s}' \
    "$TMP" "${1:-[\"git diff --check\"]}" > "$TMP/c.json"
  LOCK="$TMP/.claude/factory-board/inflight/merge.lock"
}
teardown() { rm -rf "$TMP"; }

# ── Head guard (8-11). A real git origin with a `staging` base and a `feat`
#    branch; `gh` is a stub that reports feat's head and logs every call.
#    STUB_OID       — headRefOid `gh pr view` reports
#    STUB_OID_AFTER — headRefOid reported once a merge has been attempted
#    STUB_MERGE_RC  — exit code of `gh pr merge`
head_setup() {
  setup '["git diff --check"]'
  ORIGIN="$TMP/origin.git"; git init -q --bare "$ORIGIN"
  git -C "$TMP" init -q -b staging 2>/dev/null || { git -C "$TMP" init -q; git -C "$TMP" checkout -q -b staging; }
  git -C "$TMP" -c user.email=t@t -c user.name=t commit -q --allow-empty -m base
  git -C "$TMP" remote add origin "$ORIGIN"; git -C "$TMP" push -q origin staging
  git -C "$TMP" checkout -q -b feat
  git -C "$TMP" -c user.email=t@t -c user.name=t commit -q --allow-empty -m feat
  git -C "$TMP" push -q origin feat; git -C "$TMP" checkout -q staging
  SHA=$(git -C "$TMP" rev-parse feat)
  mkdir -p "$TMP/bin"; export GH_LOG="$TMP/gh.log"; : > "$GH_LOG"
  cat > "$TMP/bin/gh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GH_LOG"
case "$1 $2" in
  "pr view")
    case "$*" in *state,mergeCommit*)
      [ "${STUB_STATE_FAIL:-0}" = 0 ] || { grep -q '^pr merge' "$GH_LOG" && exit 1; }
      state="${STUB_STATE:-OPEN}"; oid="$STUB_OID"
      if grep -q '^pr merge' "$GH_LOG"; then state="${STUB_STATE_AFTER:-OPEN}"; oid="${STUB_OID_AFTER:-$STUB_OID}"; fi
      jq -n --arg state "$state" --arg head "$oid" '{state:$state,headRefOid:$head,mergeCommit:(if $state=="MERGED" then {oid:$head} else null end)}'; exit 0 ;;
    esac
    case "$*" in *labels*)
      if [ -n "${STUB_META_AFTER:-}" ] && [ -f "$STUB_VERIFIED" ]; then printf '%s\n' "$STUB_META_AFTER"; exit 0; fi
      if [ -n "${STUB_META:-}" ]; then printf '%s\n' "$STUB_META"; else echo '{"files":[],"labels":[],"body":"","additions":0,"deletions":0,"changedFiles":0}'; fi
      exit 0 ;; esac
    oid="$STUB_OID"; grep -q '^pr merge' "$GH_LOG" && oid="${STUB_OID_AFTER:-$STUB_OID}"
    echo "feat $oid" ;;
  "pr merge") exit "${STUB_MERGE_RC:-0}" ;;
  "pr diff")
    [ "${STUB_DIFF_FAIL:-0}" = 0 ] || exit 1
    if [ -n "${STUB_DIFF:-}" ]; then printf '%b' "$STUB_DIFF"; exit 0; fi
    python3 - <<'DIFF'
import json, os
m = json.loads(os.environ.get('STUB_META') or '{"files":[],"additions":0,"deletions":0}')
for i, f in enumerate(m.get('files', [])):
    p = f['path']; print(f'diff --git a/{p} b/{p}\n--- a/{p}\n+++ b/{p}')
    added = m.get('additions', 0) if i == 0 else 0
    removed = m.get('deletions', 0) if i == 0 else 0
    if added or removed:
        print(f'@@ -1,{removed} +1,{added} @@')
        print(''.join('-old\n' for _ in range(removed)) + ''.join('+new\n' for _ in range(added)), end='')
DIFF
    ;;
  "api graphql")
    jq -n --arg head "$STUB_OID" '[{data:{repository:{defaultBranchRef:{name:"main"},pullRequest:{headRefOid:$head,state:"OPEN",baseRefName:"main",body:"",closingIssuesReferences:{pageInfo:{hasNextPage:false,endCursor:null},nodes:[{number:42,repository:{nameWithOwner:"x/y"}}]}}}}}]' ;;
  "api --paginate")
    [ "${STUB_APPROVAL:-0}" = 1 ] || { echo '[[]]'; exit 0; }
    case "$*" in
      */issues/42/comments*) cat "$STUB_COMMENTS" ;;
      */issues/1/comments*) echo '[[]]' ;;
      *) exit 1 ;;
    esac ;;
  "api repos/x/y/collaborators/owner/permission")
    [ "${STUB_PERMISSION_FAIL:-0}" = 0 ] || exit 1
    echo '{"permission":"admin"}' ;;
  *) exit 1 ;;
esac
STUB
  chmod +x "$TMP/bin/gh"
}
gate() { FACTORY_GITHUB_RETRY_DELAY=0 FACTORY_GITHUB_HALT_FILE="$TMP/halt.json" PATH="$TMP/bin:$PATH" "$GATE" --config "$TMP/c.json" --pr 1 --lock-timeout 6 "$@"; }

# Policy helpers: STUB_META is the `gh pr view --json labels,files,…` answer.
cfgset() { jq "$1" "$TMP/c.json" > "$TMP/c2.json" && mv "$TMP/c2.json" "$TMP/c.json"; }
meta() {  # $1 labels csv, $2 files csv, $3 body, $4 size
  jq -cn --arg l "$1" --arg f "$2" --arg b "${3:-}" --argjson n "${4:-1}" \
    '{labels: ($l | split(",") | map(select(. != "") | {name: .})),
      files:  ($f | split(",") | map(select(. != "") | {path: .})),
      additions: $n, deletions: 0, body: $b} | .changedFiles = (.files | length)'
}

#!/usr/bin/env bash
# shim: shell functions delegating to factory gh-guard (box 0.4)
# Source this file exactly as before: source scripts/factory-gh-guard.sh
if [ -n "${BASH_SOURCE[0]:-}" ]; then _sb_guard_src="${BASH_SOURCE[0]}"; else eval '_sb_guard_src="${(%):-%x}"'; fi
_sb_guard_dir="$(cd "$(dirname "$_sb_guard_src")" && pwd)"; unset _sb_guard_src
_FACTORY_CLI="${FACTORY_CLI:-$_sb_guard_dir/../factory-cli/target/release/factory}"
SB_GITHUB_READ="$_sb_guard_dir/factory-github-read.py"
export SB_GH_GUARD_STATE_FILE="${SB_GH_GUARD_STATE_FILE:-${TMPDIR:-/tmp}/factory-gh-budget-$$}"
sb_gh_required_read() { local kind="$1"; shift; "$_FACTORY_CLI" github-read --kind "$kind" -- "$@"; }
sb_gh_halt_check() { "$_FACTORY_CLI" github-read --check; }
sb_gh_guard_check() {
  local min="${1:-200}"
  local payload graphql_remaining graphql_reset rest_remaining now wait
  payload=$(sb_gh_required_read quota api rate_limit) || return $?
  payload=$(sb_gh_quota_merge "$payload")
  graphql_remaining=$(echo "$payload" | jq -r '.resources.graphql.remaining // 5000')
  rest_remaining=$(echo "$payload" | jq -r '.resources.core.remaining // 5000')
  if [ "$graphql_remaining" -lt "$min" ]; then
    graphql_reset=$(echo "$payload" | jq -r '.resources.graphql.reset // 0')
    now=$(date +%s)
    wait=$((graphql_reset - now + 10))
    [ "$wait" -lt 60 ] && wait=60
    [ "$wait" -gt 3600 ] && wait=3600
    echo "[gh-guard] GraphQL low: ${graphql_remaining} left (<${min}); sleeping ${wait}s" >&2
    sleep "$wait"
    return 0
  fi
  if [ "$rest_remaining" -lt 500 ]; then
    echo "[gh-guard] REST low: ${rest_remaining} left — pausing 60s to let the token breathe" >&2
    sleep 60
  fi
}
sb_gh_guard_summary() { "$_FACTORY_CLI" gh-guard summary; }
sb_gh_quota_merge() {
  local rest="$1" gql
  gql=$(gh api graphql -f query='query{rateLimit{limit remaining used resetAt}}' 2>/dev/null) || { echo "$rest"; return 0; }
  echo "$rest" | jq --argjson g "$gql" '($g.data.rateLimit // null) as $r | if $r == null then . else .resources.graphql = {limit:$r.limit,remaining:$r.remaining,used:$r.used,reset:($r.resetAt|fromdateiso8601)} end' 2>/dev/null || echo "$rest"
}
sb_gh_budget_init() { "$_FACTORY_CLI" gh-guard budget-init "${1:-150}"; }
sb_gh_budget_spend() { "$_FACTORY_CLI" gh-guard budget-spend "${1:-1}"; }
sb_gh_budget_remaining() { "$_FACTORY_CLI" gh-guard budget-remaining; }
unset _sb_guard_dir

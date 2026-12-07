#!/usr/bin/env bash
# shim: shell functions delegating to factory gh-guard (box 0.4)
# Source this file exactly as before: source scripts/factory-gh-guard.sh
if [ -n "${BASH_SOURCE[0]:-}" ]; then _factory_guard_src="${BASH_SOURCE[0]}"; else eval '_factory_guard_src="${(%):-%x}"'; fi
_factory_guard_dir="$(cd "$(dirname "$_factory_guard_src")" && pwd)"; unset _factory_guard_src
# installed layout keeps factory next to the shims; the factory repo builds it under factory-cli/
for _FACTORY_CLI in "${FACTORY_CLI:-}" "$_factory_guard_dir/factory" "$_factory_guard_dir/../factory-cli/target/release/factory"; do [ -x "$_FACTORY_CLI" ] && break; done
[ -x "$_FACTORY_CLI" ] || _FACTORY_CLI=factory
FACTORY_GITHUB_READ="$_factory_guard_dir/factory-github-read.py"
export FACTORY_GH_GUARD_STATE_FILE="${FACTORY_GH_GUARD_STATE_FILE:-${TMPDIR:-/tmp}/factory-gh-budget-$$}"
factory_gh_required_read() { local kind="$1"; shift; "$_FACTORY_CLI" github-read --kind "$kind" -- "$@"; }
factory_gh_halt_check() { "$_FACTORY_CLI" github-read --check; }
factory_gh_guard_check() {
  local min="${1:-200}"
  local payload graphql_remaining graphql_reset rest_remaining now wait
  payload=$(factory_gh_required_read quota api rate_limit) || return $?
  payload=$(factory_gh_quota_merge "$payload")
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
factory_gh_guard_summary() { "$_FACTORY_CLI" gh-guard summary; }
factory_gh_quota_merge() {
  local rest="$1" gql
  gql=$(gh api graphql -f query='query{rateLimit{limit remaining used resetAt}}' 2>/dev/null) || { echo "$rest"; return 0; }
  echo "$rest" | jq --argjson g "$gql" '($g.data.rateLimit // null) as $r | if $r == null then . else .resources.graphql = {limit:$r.limit,remaining:$r.remaining,used:$r.used,reset:($r.resetAt|fromdateiso8601)} end' 2>/dev/null || echo "$rest"
}
factory_gh_budget_init() { "$_FACTORY_CLI" gh-guard budget-init "${1:-150}"; }
factory_gh_budget_spend() { "$_FACTORY_CLI" gh-guard budget-spend "${1:-1}"; }
factory_gh_budget_remaining() { "$_FACTORY_CLI" gh-guard budget-remaining; }
unset _factory_guard_dir

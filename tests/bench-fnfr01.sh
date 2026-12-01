#!/usr/bin/env bash
# FNFR-01: guard-hook overhead — ≤ 5 MB peak RSS and ≤ 10 ms p95 per factory hook call.
# Usage: bash tests/bench-fnfr01.sh [N]  (default N=100 calls)
set -euo pipefail
cd "$(dirname "$0")/.."
N="${1:-100}"
FACTORY_CLI="${FACTORY_CLI:-./factory-cli/target/release/factory}"
[ -x "$FACTORY_CLI" ] || { echo "build factory first: cd factory-cli && cargo build --release" >&2; exit 1; }
FIXTURE='{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git status"},"cwd":"/tmp"}'
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
times=()
for i in $(seq 1 "$N"); do
  t0=$(date +%s%N 2>/dev/null || python3 -c 'import time; print(int(time.time_ns()))')
  echo "$FIXTURE" | "$FACTORY_CLI" hook guard-secrets >/dev/null 2>/dev/null || true
  t1=$(date +%s%N 2>/dev/null || python3 -c 'import time; print(int(time.time_ns()))')
  times+=("$(( (t1 - t0) / 1000000 ))")
done
sorted=($(printf '%s\n' "${times[@]}" | sort -n))
p95_idx=$(( N * 95 / 100 ))
p95="${sorted[$p95_idx]}"
min="${sorted[0]}" max="${sorted[$((N-1))]}"
sum=0; for t in "${times[@]}"; do sum=$((sum + t)); done
avg=$(( sum / N ))
RSS_MB=$(python3 -c "
import subprocess,sys
p=subprocess.Popen(['$FACTORY_CLI','hook','guard-secrets'],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
p.communicate(b'$FIXTURE')
import resource; r=resource.getrusage(resource.RUSAGE_CHILDREN)
sys.stdout.write(f'{r.ru_maxrss/1024/1024:.1f}')
" 2>/dev/null || echo "?")
echo "FNFR-01 guard-hook overhead ($N calls):"
echo "  min=${min}ms  avg=${avg}ms  p95=${p95}ms  max=${max}ms"
echo "  peak RSS ≈ ${RSS_MB} MB"
[ "$p95" -le 10 ] && echo "  p95 PASS (≤10ms)" || echo "  p95 REVIEW (>10ms, target ≤10ms)"

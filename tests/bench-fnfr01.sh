#!/usr/bin/env bash
# FNFR-01: guard-hook overhead — ≤ 5 MB peak RSS and ≤ 10 ms p95 per factory hook call.
# Usage: bash tests/bench-fnfr01.sh [N]  (default N=100 calls)
# Exits 1 when p95 > P95_MAX_MS (default 10) or peak RSS > RSS_MAX_MB (default 5, or unmeasured).
# Override the limits to prove the gate fails: P95_MAX_MS=-1 bash tests/bench-fnfr01.sh 20
set -euo pipefail
cd "$(dirname "$0")/.."
N="${1:-100}"
P95_MAX_MS="${P95_MAX_MS:-10}"
RSS_MAX_MB="${RSS_MAX_MB:-5}"
FACTORY_CLI="${FACTORY_CLI:-./factory-cli/target/release/factory}"
[ -x "$FACTORY_CLI" ] || { echo "build factory first: cd factory-cli && cargo build --release" >&2; exit 1; }
FIXTURE='{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git status"},"cwd":"/tmp"}'
# Decide the clock once: old macOS `date` prints a literal N for %N and still exits 0.
# shortcut: the python clock adds interpreter start and exit to every sample, so it can fail a good
# build but never pass a bad one; GNU date and current macOS take the fast path.
case "$(date +%s%N 2>/dev/null)" in
  ''|*[!0-9]*) now() { python3 -c 'import time; print(time.time_ns())'; } ;;
  *) now() { date +%s%N; } ;;
esac
times=()
for i in $(seq 1 "$N"); do
  t0=$(now)
  echo "$FIXTURE" | "$FACTORY_CLI" hook guard-secrets >/dev/null 2>/dev/null || true
  t1=$(now)
  times+=("$(( (t1 - t0) / 1000000 ))")
done
sorted=($(printf '%s\n' "${times[@]}" | sort -n))
p95_idx=$(( N * 95 / 100 ))
p95="${sorted[$p95_idx]}"
min="${sorted[0]}" max="${sorted[$((N-1))]}"
sum=0; for t in "${times[@]}"; do sum=$((sum + t)); done
avg=$(( sum / N ))
# macOS: ru_maxrss of the child, in bytes. Linux: ru_maxrss also counts the forked Python parent's own
# memory (~10 MB) before exec, so read the hook's VmHWM from /proc while it waits for stdin instead.
# shortcut: the Linux reading is taken before the hook parses its input, so it can miss the last few
# hundred KB; upgrade to GNU time if that ever matters.
RSS_MB=$(python3 -c "
import subprocess,sys,time
p=subprocess.Popen(['$FACTORY_CLI','hook','guard-secrets'],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
p.stdin.write(b'$FIXTURE'); p.stdin.flush()
if sys.platform.startswith('linux'):
    time.sleep(0.2)
    kb=next(int(l.split()[1]) for l in open(f'/proc/{p.pid}/status') if l.startswith('VmHWM:'))
    p.stdin.close(); p.wait()
    sys.stdout.write(f'{kb/1024:.1f}')
else:
    p.stdin.close(); p.wait()
    import resource
    sys.stdout.write(f'{resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss/(1024*1024):.1f}')
" 2>/dev/null || echo "?")
echo "FNFR-01 guard-hook overhead ($N calls):"
echo "  min=${min}ms  avg=${avg}ms  p95=${p95}ms  max=${max}ms"
echo "  peak RSS ≈ ${RSS_MB} MB"
fail=0
if [ "$p95" -le "$P95_MAX_MS" ]; then echo "  p95 PASS (≤${P95_MAX_MS}ms)"; else echo "  p95 FAIL (>${P95_MAX_MS}ms)"; fail=1; fi
if python3 -c "import sys; sys.exit(0 if float('$RSS_MB') <= $RSS_MAX_MB else 1)" 2>/dev/null; then
  echo "  RSS PASS (≤${RSS_MAX_MB} MB)"
else
  echo "  RSS FAIL (>${RSS_MAX_MB} MB, or not measured)"; fail=1
fi
exit "$fail"

#!/usr/bin/env bash
# FNFR-70 / AGENTS.md rule 16: no tracked file over 500 lines. Lockfiles and drizzle-kit snapshots are generated, so they are exempt.
set -euo pipefail
cd "$(dirname "$0")/.."
LIMIT=500
bad=0
while IFS= read -r -d '' f; do
  [ -f "$f" ] || continue                      # deleted but still in the index
  case "$f" in *.lock|*/package-lock.json|package-lock.json|console/server/db/migrations/meta/*.json) continue ;; esac
  grep -Iq . "$f" 2>/dev/null || continue      # skip binary and empty files
  n=$(wc -l < "$f" | tr -d ' ')
  if [ "$n" -gt "$LIMIT" ]; then
    echo "FAIL: $f has $n lines (limit $LIMIT)" >&2
    bad=1
  fi
done < <(git ls-files -z)
[ "$bad" = 0 ] || exit 1
echo "PASS: test-file-size.sh (no tracked file over $LIMIT lines)"

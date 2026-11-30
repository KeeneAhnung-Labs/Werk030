#!/usr/bin/env bash
# factory-labels.sh — create SoulTech factory labels on a repo.
# Usage: factory-labels.sh --repo owner/name [--dry-run]
set -euo pipefail

REPO="" DRY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    *) echo "usage: factory-labels.sh --repo owner/name [--dry-run]" >&2; exit 64 ;;
  esac
done
[ -n "$REPO" ] || { echo "--repo is required" >&2; exit 64; }

create() {
  local name="$1" color="$2" desc="$3"
  if [ "$DRY" -eq 1 ]; then echo "  + $name ($color) — $desc"; return; fi
  if gh label create "$name" --repo "$REPO" --color "${color#\#}" --description "$desc" 2>/dev/null; then
    echo "  ✓ created: $name"
  elif gh label edit "$name" --repo "$REPO" --color "${color#\#}" --description "$desc" 2>/dev/null; then
    echo "  ~ updated: $name"
  else
    echo "  ! failed:  $name" >&2
  fi
}

echo "Factory labels → $REPO${DRY:+ (dry run)}"
create "dept:business"          "#0075ca" "Business department request"
create "dept:marketing"         "#e4e669" "Marketing department request"
create "dept:dev"               "#6f42c1" "Engineering/developer task"
create "lane:spec"              "#d93f0b" "Spec lane: turns requests into cards"
create "lane:launch"            "#f9d0c4" "Launch lane: produces launch drafts"
create "release:customer-facing" "#0e8a16" "Merge triggers launch draft creation"
create "needs:acceptance"       "#c5def5" "Requires acceptance before closing"
echo "Done."

#!/usr/bin/env bash
# factory-setup-labels.sh — create SoulTech Factory labels on a GitHub repo
# Usage: scripts/factory-setup-labels.sh <owner/repo>
set -euo pipefail

REPO="${1:?usage: factory-setup-labels.sh <owner/repo>}"

gh_label() {
  local name="$1" color="$2" desc="$3"
  if gh label list --repo "$REPO" --json name -q '.[].name' 2>/dev/null | grep -qx "$name"; then
    echo "  ✓ already exists: $name"
  else
    gh label create "$name" --repo "$REPO" --color "$color" --description "$desc" 2>/dev/null \
      && echo "  + created: $name" \
      || echo "  ⚠ could not create: $name"
  fi
}

echo "Factory labels → $REPO"
echo ""

# Change lane classification (AGENTS.md §Change lanes)
gh_label "lane:green"  "0E8A16" "Green lane — screens, text, tests, no approval needed"
gh_label "lane:yellow" "FBCA04" "Yellow lane — new features, no money/personal data"
gh_label "lane:red"    "B60205" "Red lane — DB/access/money/secrets/infra — review before prod"

# Factory request types
gh_label "lane:spec"    "0075CA" "Factory spec request — agent will produce dev cards"
gh_label "lane:launch"  "7057FF" "Factory launch request — agent will produce launch copy"

# Human decision signals
gh_label "factory:approved"  "0E8A16" "Human approved this agent-proposed change"
gh_label "factory:sent-back" "FBCA04" "Sent back for revision"
gh_label "factory:rejected"  "B60205" "Rejected by human reviewer"

echo ""
echo "✓ labels set up on $REPO"

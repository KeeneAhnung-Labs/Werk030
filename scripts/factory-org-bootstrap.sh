#!/usr/bin/env bash
# factory-org-bootstrap.sh — create an org + repo link in the factory DB without the console UI
# Usage: scripts/factory-org-bootstrap.sh <slug> "<Display Name>" [--repo-url <url>] [--installation-id <id>] [--dry-run]
set -euo pipefail

SLUG=""
NAME=""
REPO_URL=""
INSTALLATION_ID=""
DRY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo-url)        REPO_URL="$2"; shift 2 ;;
    --installation-id) INSTALLATION_ID="$2"; shift 2 ;;
    --dry-run)         DRY=1; shift ;;
    -*)  echo "unknown flag: $1" >&2; exit 64 ;;
    *)
      if   [[ -z "$SLUG" ]]; then SLUG="$1"
      elif [[ -z "$NAME" ]]; then NAME="$1"
      else echo "unexpected arg: $1" >&2; exit 64
      fi
      shift ;;
  esac
done

if [[ -z "$SLUG" || -z "$NAME" ]]; then
  echo "usage: factory-org-bootstrap.sh <slug> \"<Display Name>\" [--repo-url <url>] [--installation-id <id>] [--dry-run]"
  exit 64
fi

PSQL="docker exec soultech-factory-postgres-1 psql -U stf -d soultech_factory"

if ! docker exec soultech-factory-postgres-1 true 2>/dev/null; then
  echo "error: soultech-factory-postgres-1 is not running. Start: docker compose up -d" >&2
  exit 1
fi

ORG_SQL="INSERT INTO orgs (id, slug, name, settings, created_at)
VALUES (gen_random_uuid(), '$SLUG', '$NAME', '{}', now())
ON CONFLICT (slug) DO NOTHING;"

REPO_SQL=""
if [[ -n "$REPO_URL" ]]; then
  INSTALL_VAL="0"
  [[ -n "$INSTALLATION_ID" ]] && INSTALL_VAL="$INSTALLATION_ID"
  REPO_SQL="INSERT INTO repo_links (id, org_id, repo, default_branch, github_installation_id, verify_commands, protected_paths, created_at)
SELECT gen_random_uuid(), o.id, '$REPO_URL', 'main', $INSTALL_VAL, '{}', '{}', now()
FROM orgs o WHERE o.slug = '$SLUG'
ON CONFLICT (org_id, repo) DO NOTHING;"
fi

if [[ $DRY -eq 1 ]]; then
  echo "[dry-run] org SQL:"
  echo "$ORG_SQL"
  [[ -n "$REPO_SQL" ]] && echo "" && echo "[dry-run] repo_links SQL:" && echo "$REPO_SQL"
  exit 0
fi

echo "Creating org '$SLUG' ($NAME)..."
$PSQL -c "$ORG_SQL"

if [[ -n "$REPO_SQL" ]]; then
  echo "Linking repo $REPO_URL..."
  $PSQL -c "$REPO_SQL"
fi

echo ""
echo "Result:"
$PSQL -c "SELECT id, slug, name, created_at FROM orgs WHERE slug = '$SLUG';"
[[ -n "$REPO_URL" ]] && $PSQL -c "SELECT id, repo, github_installation_id FROM repo_links WHERE org_id = (SELECT id FROM orgs WHERE slug = '$SLUG');"

echo ""
[[ -z "$INSTALLATION_ID" ]] && echo "⚠ No installation ID — get it from CTO then re-run with --installation-id <id>"
echo "✓ Org '$SLUG' ready. Open http://localhost:3000/orgs/$SLUG to manage it."

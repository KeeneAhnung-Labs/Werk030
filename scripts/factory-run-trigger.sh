#!/usr/bin/env bash
# factory-run-trigger.sh — trigger a factory crew run from CLI without the console UI
# Usage: scripts/factory-run-trigger.sh <org-slug> <crew-type> [--repo-url <url>] [--input <json-string>]
#
# crew-type: spec | launch | marketing-content | marketing-seo
set -euo pipefail

ORG_SLUG=""
CREW_TYPE=""
REPO_URL=""
INPUT_JSON=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo-url) REPO_URL="$2"; shift 2 ;;
    --input)    INPUT_JSON="$2"; shift 2 ;;
    -*)  echo "unknown flag: $1" >&2; exit 64 ;;
    *)
      if   [[ -z "$ORG_SLUG"  ]]; then ORG_SLUG="$1"
      elif [[ -z "$CREW_TYPE" ]]; then CREW_TYPE="$1"
      else echo "unexpected arg: $1" >&2; exit 64
      fi
      shift ;;
  esac
done

VALID_TYPES="spec|launch|marketing-content|marketing-seo"
if [[ -z "$ORG_SLUG" || -z "$CREW_TYPE" ]]; then
  echo "usage: factory-run-trigger.sh <org-slug> <crew-type> [--repo-url <url>] [--input <json>]"
  echo "crew-type: $VALID_TYPES"
  exit 64
fi
if [[ ! "$CREW_TYPE" =~ ^(spec|launch|marketing-content|marketing-seo)$ ]]; then
  echo "error: crew-type must be one of: $VALID_TYPES" >&2; exit 64
fi

PSQL="docker exec soultech-factory-postgres-1 psql -U stf -d soultech_factory -t -A"

if ! docker exec soultech-factory-postgres-1 true 2>/dev/null; then
  echo "error: factory postgres not running. Start: docker compose up -d" >&2; exit 1
fi
if ! docker exec soultech-factory-nats-1 true 2>/dev/null; then
  echo "error: factory nats not running. Start: docker compose up -d" >&2; exit 1
fi

ORG_ID=$($PSQL -c "SELECT id FROM orgs WHERE slug = '$ORG_SLUG';" 2>/dev/null | head -1)
if [[ -z "$ORG_ID" ]]; then
  echo "error: org '$ORG_SLUG' not found in factory DB." >&2
  echo "       Run: scripts/factory-org-bootstrap.sh $ORG_SLUG \"<Name>\"" >&2
  exit 1
fi

RUN_ID=$(python3 -c "import uuid; print(uuid.uuid4())" 2>/dev/null || echo "$(date +%s)-manual")
SUBJECT="factory.crew.$CREW_TYPE"

PAYLOAD="{\"org_id\":\"$ORG_ID\",\"run_id\":\"$RUN_ID\",\"type\":\"$CREW_TYPE\""
[[ -n "$REPO_URL" ]]   && PAYLOAD="$PAYLOAD,\"repo_url\":\"$REPO_URL\""
[[ -n "$INPUT_JSON" ]] && PAYLOAD="$PAYLOAD,\"input\":$INPUT_JSON"
PAYLOAD="$PAYLOAD}"

echo "Publishing to $SUBJECT"
echo "Payload: $PAYLOAD"
echo ""

docker exec soultech-factory-nats-1 \
  sh -c "nats pub '$SUBJECT' '$PAYLOAD'" 2>&1 || \
  docker exec soultech-factory-nats-1 \
  nats pub --server nats://localhost:4222 "$SUBJECT" "$PAYLOAD" 2>&1

echo ""
echo "✓ Run $RUN_ID queued for org $ORG_SLUG ($CREW_TYPE)"
echo "  Watch: docker logs soultech-factory-crews-1 --follow"

#!/usr/bin/env bash
# ==============================================================================
# Astralink Commerce — Read-Only Secret Manager Version & Wiring Audit
# ==============================================================================
# Verifies that all 9 Firebase App Hosting bindings (in apps/main/apphosting.yaml)
# and 3 Medusa-only runtime secrets exist with at least one ENABLED version in
# Google Cloud Secret Manager WITHOUT ever accessing or printing secret values.
#
# Usage (Google Cloud Shell):
#   bash apps/main/Astralink-Commerce/scripts/verify-secret-versions.sh
# ==============================================================================

set -euo pipefail

PROJECT_ID="${PROJECT_ID:-spartan-monument-v7cdj}"
MEDUSA_URL="${MEDUSA_URL:-https://astralink-commerce-zs2bc4aj2q-de.a.run.app}"

APPHOSTING_SECRETS=(
  "astralink-main-medusa-backend-url"
  "astralink-commerce-internal-token"
  "astralink-main-medusa-publishable-key"
  "astralink-main-medusa-bookstore-publishable-key"
  "astralink-main-medusa-admin-api-token"
  "astralink-main-medusa-region-id"
  "astralink-main-medusa-sales-channel-id"
  "astralink-main-medusa-bookstore-sales-channel-id"
  "astralink-main-medusa-stock-location-id"
)

MEDUSA_ONLY_SECRETS=(
  "astralink-commerce-database-url"
  "astralink-commerce-jwt-secret"
  "astralink-commerce-cookie-secret"
)

if ! command -v gcloud >/dev/null 2>&1; then
  echo "[error] gcloud CLI not found. Run this script in Google Cloud Shell." >&2
  exit 2
fi

missing_or_empty=0

check_secret() {
  local name="$1"
  local group="$2"
  if ! gcloud secrets describe "$name" --project="$PROJECT_ID" >/dev/null 2>&1; then
    printf "  [MISSING]  %-52s (%s)\n" "$name" "$group"
    missing_or_empty=$((missing_or_empty + 1))
    return
  fi

  local enabled_count
  enabled_count="$(gcloud secrets versions list "$name" \
    --project="$PROJECT_ID" \
    --filter="state=ENABLED" \
    --format="value(name)" 2>/dev/null | wc -l | tr -d ' ')"

  if [ "${enabled_count:-0}" -ge 1 ]; then
    printf "  [OK]       %-52s (%s, enabled_versions=%s)\n" "$name" "$group" "$enabled_count"
  else
    printf "  [NO-VER]   %-52s (%s, enabled_versions=0)\n" "$name" "$group"
    missing_or_empty=$((missing_or_empty + 1))
  fi
}

echo "=== Read-Only Secret Manager Version Audit (project=${PROJECT_ID}) ==="
echo "(Metadata only — secret payloads are never accessed or printed.)"
echo ""

for s in "${APPHOSTING_SECRETS[@]}"; do
  check_secret "$s" "apphosting.yaml"
done

for s in "${MEDUSA_ONLY_SECRETS[@]}"; do
  check_secret "$s" "medusa-cloudrun"
done

echo ""
echo "=== Medusa Cloud Run Liveness Check ==="
http_code="$(curl -sS -o /dev/null -w "%{http_code}" -m 10 "${MEDUSA_URL}/health" || echo "000")"
echo "  GET ${MEDUSA_URL}/health -> HTTP ${http_code}"

echo ""
if [ "$missing_or_empty" -gt 0 ] || [ "$http_code" != "200" ]; then
  echo "[FAILED] missing_or_empty_secrets=${missing_or_empty} medusa_health_http=${http_code}"
  exit 1
fi

echo "[PASS] All 9 App Hosting bindings + 3 Medusa runtime secrets have ENABLED versions and Medusa /health is 200 OK."

#!/usr/bin/env bash
# ==============================================================================
# Astralink-Commerce — Google Cloud Shell Single Bootstrap Entrypoint
# ==============================================================================
# Default behavior (no flags):
#   1. Sets target project `spartan-monument-v7cdj` and region `asia-east1`.
#   2. Runs read-only Firebase/env inspection (`inspect-and-prepare-env.mjs`).
#   3. Runs read-only GCP infrastructure audit + asia-east1 cost estimate (`--check`).
#   Makes ZERO mutations unless explicitly approved via `--apply --confirm-apply`.
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
COMMERCE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

export PROJECT_ID="${PROJECT_ID:-spartan-monument-v7cdj}"
export REGION="${REGION:-asia-east1}"

if command -v gcloud >/dev/null 2>&1; then
  gcloud config set project "$PROJECT_ID" --quiet >/dev/null 2>&1 || true
fi

if [ "$#" -eq 0 ] || [ "$1" = "--check" ]; then
  echo "=== Step 1/2: Read-Only Firebase & Environment Readiness Check ==="
  node "${COMMERCE_DIR}/scripts/inspect-and-prepare-env.mjs"
  echo ""
  echo "=== Step 2/2: Read-Only Google Cloud Audit & Monthly Cost Estimate (${REGION}) ==="
  exec bash "${COMMERCE_DIR}/scripts/gcp-setup-medusa.sh" --check
fi

exec bash "${COMMERCE_DIR}/scripts/gcp-setup-medusa.sh" "$@"

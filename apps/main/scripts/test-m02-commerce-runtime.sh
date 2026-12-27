#!/usr/bin/env bash
set -euo pipefail
commerce_port="${ASTRALINK_ISOLATED_COMMERCE_PORT:-9001}"
[[ "$commerce_port" =~ ^[0-9]{4,5}$ ]] && ((10#$commerce_port >= 1024 && 10#$commerce_port <= 65535)) || exit 2
node scripts/isolated-run.mjs commerce start > /tmp/m02-review-runtime.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in $(seq 1 60); do
  kill -0 "$pid" 2>/dev/null || break
  if curl -fsS "http://127.0.0.1:$commerce_port/health"; then
    node scripts/test-m02-commerce-boundary.mjs
    node scripts/test-m02-customer-runtime.mjs
    if [ "${M03_CATALOGUE_RULES:-false}" = true ]; then node scripts/test-m03-medusa-runtime.mjs; fi
    exit 0
  fi
  sleep 1
done
cat /tmp/m02-review-runtime.log
exit 1

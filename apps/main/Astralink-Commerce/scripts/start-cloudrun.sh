#!/bin/sh
set -eu

if [ -x "/app/node_modules/.bin/medusa" ]; then
  MEDUSA_BIN="/app/node_modules/.bin/medusa"
elif [ -x "../../node_modules/.bin/medusa" ]; then
  MEDUSA_BIN="../../node_modules/.bin/medusa"
elif [ -x "./node_modules/.bin/medusa" ]; then
  MEDUSA_BIN="./node_modules/.bin/medusa"
else
  MEDUSA_BIN="medusa"
fi

# Run read-only connectivity preflight when enabled or prior to startup migrations
if [ "${RUN_DB_PREFLIGHT:-false}" = "true" ] || [ "${RUN_MIGRATIONS_ON_STARTUP:-false}" = "true" ]; then
  if [ -f "/app/scripts/db-preflight.mjs" ]; then
    echo "[Astralink-Commerce] Running read-only PostgreSQL connectivity preflight..."
    node /app/scripts/db-preflight.mjs
  elif [ -f "./scripts/db-preflight.mjs" ]; then
    echo "[Astralink-Commerce] Running read-only PostgreSQL connectivity preflight..."
    node ./scripts/db-preflight.mjs
  fi
fi

# Run database migrations automatically only when explicitly enabled (e.g., Cloud Run Job or first deploy)
if [ "${RUN_MIGRATIONS_ON_STARTUP:-false}" = "true" ]; then
  echo "[Astralink-Commerce] Running Medusa v2 database migrations..."
  "$MEDUSA_BIN" db:migrate
fi

# Start Medusa v2 server bound to Cloud Run's PORT (defaults to 9000 locally)
echo "[Astralink-Commerce] Starting Medusa v2 on port ${PORT:-9000}..."
exec "$MEDUSA_BIN" start -H 0.0.0.0 -p "${PORT:-9000}"

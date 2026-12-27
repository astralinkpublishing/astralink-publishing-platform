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

if [ -f "/app/scripts/db-preflight.mjs" ]; then
  PREFLIGHT_SCRIPT="/app/scripts/db-preflight.mjs"
elif [ -f "./scripts/db-preflight.mjs" ]; then
  PREFLIGHT_SCRIPT="./scripts/db-preflight.mjs"
else
  PREFLIGHT_SCRIPT=""
fi

if [ -n "$PREFLIGHT_SCRIPT" ]; then
  echo "[Astralink-Commerce] Step 1/3: Running read-only PostgreSQL connectivity preflight..."
  node "$PREFLIGHT_SCRIPT"
fi

echo "[Astralink-Commerce] Step 2/3: Running Medusa v2 PostgreSQL migrations..."
"$MEDUSA_BIN" db:migrate

echo "[Astralink-Commerce] Step 3/3: Running idempotent production seed..."
if [ -f "./src/scripts/seed.js" ]; then
  exec "$MEDUSA_BIN" exec ./src/scripts/seed.js
elif [ -f "/app/.medusa/server/src/scripts/seed.js" ]; then
  exec "$MEDUSA_BIN" exec /app/.medusa/server/src/scripts/seed.js
elif [ -f "/app/src/scripts/seed.ts" ]; then
  exec "$MEDUSA_BIN" exec /app/src/scripts/seed.ts
else
  echo "[error] Could not locate compiled seed.js or source seed.ts." >&2
  exit 1
fi

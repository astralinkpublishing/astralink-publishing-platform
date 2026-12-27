#!/usr/bin/env bash
# Package only the test receiver and its dependencies. No deployment or secret reads.
set -euo pipefail
cd "$(dirname "$0")/../server"
out=$(mktemp -d)
cp --parents package.json package-lock.json razorpay-test-cloud-run.mjs \
  commercial/razorpay-{http,sandbox}.mjs foundation/{firebase,auth,transactions,shared-sandbox}.mjs \
  submissions/{private-files,access,file-validation}.mjs "$out/"
cat > "$out/Dockerfile" <<'DOCKER'
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
USER node
CMD ["node", "razorpay-test-cloud-run.mjs"]
DOCKER
printf '%s\n' "$out"

# Build candidate only. No credentials, seed, migration or deploy at image build time.
FROM node:24.11.1-bookworm-slim AS build
WORKDIR /app
ARG DISABLE_MEDUSA_ADMIN=false
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund
COPY medusa-config.ts tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
ENV MEDUSA_TELEMETRY_DISABLED=1 DISABLE_MEDUSA_ADMIN=${DISABLE_MEDUSA_ADMIN} ZOHO_PAYMENTS_ENV=sandbox ALLOW_LIVE_PAYMENTS=false
RUN NODE_ENV=development npm run build

FROM node:24.11.1-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=9000 ZOHO_PAYMENTS_ENV=sandbox ALLOW_LIVE_PAYMENTS=false MEDUSA_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.medusa/server ./.medusa/server
COPY --from=build --chown=node:node /app/tsconfig.json ./tsconfig.json
COPY --from=build --chown=node:node /app/scripts/start-cloudrun.sh ./scripts/start-cloudrun.sh
COPY --from=build --chown=node:node /app/scripts/run-setup-job.sh ./scripts/run-setup-job.sh
COPY --from=build --chown=node:node /app/scripts/db-preflight.mjs ./scripts/db-preflight.mjs
COPY --from=build --chown=node:node /app/src/scripts ./src/scripts
COPY --from=build --chown=node:node /app/src/data ./src/data
RUN chmod +x /app/scripts/start-cloudrun.sh /app/scripts/run-setup-job.sh
USER node
WORKDIR /app/.medusa/server
EXPOSE 9000
CMD ["/app/scripts/start-cloudrun.sh"]

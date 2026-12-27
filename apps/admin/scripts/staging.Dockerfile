FROM node:24-bookworm-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
COPY package.json package-lock.json ./
COPY server/package.json server/package-lock.json ./server/
RUN npm ci --ignore-scripts --no-audit --no-fund && \
    npm ci --prefix server --ignore-scripts --no-audit --no-fund && \
    ./node_modules/.bin/playwright install --with-deps --only-shell chromium && \
    apt-get update && apt-get install -y --no-install-recommends fontconfig fonts-noto-core && \
    rm -rf /var/lib/apt/lists/* && npm cache clean --force
COPY server ./server
COPY src ./src
COPY preview ./preview
COPY scripts ./scripts
USER node
RUN node scripts/check-staging-image.mjs --dependencies
CMD ["node","server/publishing-requests/staging-runtime.mjs"]

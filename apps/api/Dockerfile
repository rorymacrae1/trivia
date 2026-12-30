# API image (ADR-0012 pattern A, ADR-0016). Build from the repo root:
#   docker build -f apps/api/Dockerfile -t t10-api .
# Commands (working directory apps/api):
#   node dist/bin/server.mjs                                 the API (default)
#   node dist/bin/migrate.mjs                                migrations + partitions, owner role (pre-deploy)
#   node dist/bin/content-import.mjs [--promote-drafts]     seed import (--promote-drafts: staging only, guarded)
#   node dist/bin/retention.mjs                              ADR-0009 §7 retention (also run by the job loop)
#   node dist/bin/league-review.mjs                          league scores held for review (docs/alerts.md)

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/domain/package.json packages/domain/
COPY packages/contracts/package.json packages/contracts/
COPY packages/content/package.json packages/content/
RUN npm ci --workspace @t10/api --ignore-scripts
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api
RUN npm run build --workspace @t10/api

# Production dependencies, installed where npm is available.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/domain/package.json packages/domain/
COPY packages/contracts/package.json packages/contracts/
COPY packages/content/package.json packages/content/
RUN npm ci --workspace @t10/api --omit=dev --ignore-scripts

# Runtime: no npm, npx or corepack. Nothing here installs packages, and their bundled dependencies
# (tar, cross-spawn, ...) carried most of the image's HIGH findings.
FROM node:22-bookworm-slim
ENV NODE_ENV=production
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY package.json package-lock.json ./
COPY --from=deps /app/node_modules node_modules
COPY apps/api/package.json apps/api/
COPY apps/api/migrations apps/api/migrations
COPY apps/api/fonts apps/api/fonts
COPY apps/api/scripts/predeploy-staging.sh apps/api/scripts/predeploy-staging.sh
COPY --from=build /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
USER node
CMD ["node", "--enable-source-maps", "dist/bin/server.mjs"]

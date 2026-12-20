# API image (ADR-0012 pattern A, ADR-0016). Build from the repo root:
#   docker build -f apps/api/Dockerfile -t t10-api .
# Commands (working directory apps/api):
#   node dist/bin/server.mjs                                 the API (default)
#   node dist/bin/migrate.mjs                                migrations + partitions, owner role (pre-deploy)
#   node dist/bin/content-import.mjs [--promote-drafts]     seed import (--promote-drafts: staging only, guarded)
#   node dist/bin/retention.mjs                              ADR-0009 §7 retention (also run by the job loop)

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

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/domain/package.json packages/domain/
COPY packages/contracts/package.json packages/contracts/
COPY packages/content/package.json packages/content/
RUN npm ci --workspace @t10/api --omit=dev --ignore-scripts && npm cache clean --force
COPY apps/api/migrations apps/api/migrations
COPY apps/api/scripts/predeploy-staging.sh apps/api/scripts/predeploy-staging.sh
COPY --from=build /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
USER node
CMD ["node", "--enable-source-maps", "dist/bin/server.mjs"]

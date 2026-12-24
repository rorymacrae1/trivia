#!/bin/sh
# Render pre-deploy for STAGING (render.yaml, ADR-0016 §3–§4). Runs from the API image before the new version
# takes traffic. A script, not an inline command: Render already wraps preDeployCommand in a shell, and nested
# quoting broke it. Staging uses the database's single owner login for the import too (ADR-0016 §4);
# production sets its own CONTENT_DATABASE_URL and never passes --promote-drafts.
set -eu
cd /app/apps/api
node dist/bin/migrate.mjs
CONTENT_DATABASE_URL="${CONTENT_DATABASE_URL:-$DATABASE_URL}" node dist/bin/content-import.mjs --promote-drafts --replace-future-days --relabel

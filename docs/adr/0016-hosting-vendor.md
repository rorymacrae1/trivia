# ADR-0016: Hosting vendor (Vercel for the site, Render in Frankfurt for the API and Postgres)

Status: Proposed · Date: 2026-12-18 · Implements: [ADR-0012](0012-scale-and-capacity.md) (vendor left open; PRD §18) · Related: [ADR-0008](0008-backend-architecture.md) (runtime, CI), [ADR-0009](0009-guest-identity-and-sessions.md) §2–§4 (first-party cookie, CSRF, rate limits), [ADR-0011](0011-data-model.md) (roles), [ADR-0014](0014-content-editorial-workflow.md) §8 (only verified content is published)

## Context

ADR-0012 chose the hosting pattern: a regional container platform, managed Postgres, a CDN in front, one hostname. It left the vendor open, and the vendor blocks three things: a staging environment for API mode (M5f), the overdue Safari and installed-iOS cookie tests (M5c), and a deploy pipeline. The SPA already runs on Vercel (`apps/web/vercel.json`) in local mode.

The project has one or two developers, so operational effort weighs as much as the ADR-0012 checklist.

## Options considered

All options keep Vercel for the SPA and forward `/api/*` to the API with a rewrite, so the cookie stays first-party.

|                                 | Render, Frankfurt (chosen)                                                                     | Fly.io, Frankfurt/Amsterdam         | Google Cloud Run + Cloud SQL                 | AWS ECS Fargate + RDS Multi-AZ |
| ------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------- | ------------------------------ |
| Ops effort                      | Lowest: Git-driven Docker deploys, Blueprint file                                              | Low to medium                       | Medium (IAM, networking, connector)          | Highest                        |
| Postgres HA and restore         | HA standby (plans ≥ 1 CPU), point-in-time restore on paid plans: **window to verify ≥ 7 days** | Managed Postgres, newer: **verify** | Complete                                     | Complete                       |
| In-process sweeper and job loop | Always-on service                                                                              | Always-on machines                  | Needs min instances and always-allocated CPU | Fine                           |
| WAF, logs, OTLP                 | Basic: Vercel Firewall in front, **verify log export**                                         | Basic                               | Complete                                     | Complete                       |
| Monthly floor (estimate)        | Low                                                                                            | Lowest                              | Medium                                       | Highest                        |

Rejected outright: running the API as Vercel Functions (ADR-0012 pattern B: per-request instances fight the long-lived pool, row-locked round transactions and in-process background loops); Railway or a self-run Postgres container (no managed HA and point-in-time restore); Kubernetes (ADR-0012).

## Decision

### 1. Vendors

- **Site:** Vercel, unchanged. A second Vercel project from the same repo serves staging (`VITE_DATA_SOURCE=api`).
- **API and Postgres:** Render, region `frankfurt`. The API is a Docker web service described in `render.yaml`; the database is Render Postgres 17, matching local, CI and Testcontainers.
- **Routing:** `apps/web/vercel.json` rewrites `/api/:path*` to the Render service, only for the staging host (a `has: host` condition), so the production site is untouched until it moves to API mode. Since December 2026 the same forward also covers `tengle.app`, one entry per host.

### 2. The image

`apps/api/Dockerfile`, built from the repo root. The workspace packages export TypeScript, so the image runs an esbuild bundle (`npm run build -w @t10/api`, `apps/api/scripts/build.mjs`): `@t10/*` code is bundled, npm dependencies stay external and are installed with `npm ci --omit=dev` in a separate stage and copied in, so the runtime image has no npm, npx or corepack (their bundled packages carried 35 of the 45 HIGH/CRITICAL findings Trivy reported on the base image). esbuild is a build-time dev dependency (already in the tree through tsx), not a runtime one. Bundles go to `dist/bin/` so the migrations folder resolves as in development. One image, four commands: `server`, `migrate`, `content-import`, `retention`.

### 3. Deploys

- Render deploys `main` only after GitHub checks pass (`autoDeployTrigger: checksPass`). No deploy secrets live in GitHub.
- The CI `image` job builds the image, scans it with Trivy (a HIGH or CRITICAL finding with a fix available fails; the Debian findings with no fix upstream do not), and runs the deploy sequence against a Postgres service: migrate twice, the promotion guard (both refusals), the staging import, then boot in production mode and read `/readyz` and `/api/v1/categories`.
- Render's pre-deploy command runs `migrate` and then the content import, before the new version takes traffic. Migrations never run on boot (ADR-0008). Migrations stay backward compatible with the running version (expand, then contract), because the old version keeps serving during the deploy.
- The health check is `/readyz` (database reachable, migrations applied).

### 4. Staging compromises (never in production)

| Staging                                               | Production requirement                                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| One API instance on the smallest paid plan            | ≥ 2 instances across zones (ADR-0012)                                                                    |
| Database `0.1 CPU`, no HA                             | HA standby, plan ≥ 1 CPU, point-in-time restore ≥ 7 days                                                 |
| API, migrations and import use the single owner login | Separate logins granted `t10_app` and `t10_content` (ADR-0011); needs Render to allow role creation (§5) |
| Draft seed promoted to verified                       | Only human-verified content (ADR-0014 §8)                                                                |

Draft promotion (`content-import --promote-drafts`) requires `DEPLOY_ENV=staging` **and** a database whose name ends in `_staging`, so one wrong variable cannot publish drafts to production. CI proves both refusals.

### 5. Trial acceptance (before this ADR is accepted)

Run on staging, results in `docs/evidence/hosting-trial.md`:

1. Migrations succeed with Render's owner login, including `CREATE ROLE` (migrations 0002, 0008). If refused, decide how roles are created on Render before production.
2. The database plan's point-in-time restore window, and what the production plan offers (≥ 7 days required).
3. Through the Vercel rewrite: `Set-Cookie` arrives first-party with `__Host-` attributes; `X-Forwarded-For` has the hop count `TRUST_PROXY=4` assumes (checked 1 January 2027: 2 was too few, and players shared rate limits) (per-IP rate limits see the real client); the rewrite adds acceptable latency (p95 action time against the ADR-0008 targets).
4. Logs: retention and export options in the EU.
5. Then the M5c device tests: Safari cookie survives 8 days; installed iOS app vs Safari identity (decides M7c).

## Consequences

- Staging exists without new accounts beyond Render; the vendor stays a two-way door (OCI image, env vars, health check, Postgres URL).
- Two hops (Vercel edge, Render proxy) sit in front of every API call. If the trial shows the latency or header behaviour is wrong, the fallback is Render's own custom domain for the API with the site on a sibling subdomain, which needs a cookie and CORS review (ADR-0009 §2).
- Production on Render needs the HA plan and per-role logins; both are checked in the trial, not assumed.
- Open: Render's WAF is basic. Per-IP rules at the edge come from Vercel Firewall on the site project.

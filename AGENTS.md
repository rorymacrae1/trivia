# AGENTS.md: Top 10 Trivia

Top 10 Trivia: a browser trivia game where players rank factual answers by position in a verified top ten (see [PRD.md](PRD.md)). The SPA (React + TypeScript + Vite) runs on bundled questions and localStorage by default; built with `VITE_DATA_SOURCE=api` it plays against the Fastify + PostgreSQL backend (plan M5f).
Status: M1–M4 (prototype) done. M5a–M5d committed; M5e (jobs, Daily progress, streaks, `/daily/today`, `/categories`, `/me/history`, `/me/stats`, `/me/import`) in the working tree, uncommitted; M5f steps 1–4 uncommitted (API client, screens through `src/data/views`, rounds through `src/hooks/rounds`, history import, API e2e, content kept out of the API bundle); the default data source is still `local`, because no verified content is published yet. See the status block in [docs/plan.md](docs/plan.md).
Sign-in and weekly leagues ([ADR-0019](docs/adr/0019-sign-in-and-weekly-leagues.md), PR #3): Google sign-in (`/api/v1/auth/google/*`, modules `identity` and `leagues`, `/api/v1/league`), off unless `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (sign-in) and `LEAGUES_ENABLED` (leagues) are set; `RATE_LIMIT_SIGN_IN_PER_HOUR` limits callbacks (a limited one returns `?signin=busy`). Sign in with Apple (`APPLE_*`) and a six-digit code by email (`BREVO_API_KEY`, `EMAIL_FROM`) are in [ADR-0022](docs/adr/0022-more-ways-to-sign-in.md), each off until set; `link: true` adds a login to the signed-in player. The e2e API server fakes Google's and Apple's token endpoints and the email vendor (`GET /__test/email?to=`), and exposes `POST /__test/jobs` to run due jobs.
Player names ([ADR-0031](docs/adr/0031-made-up-names-only.md)): the server makes every name up (`generateUsername`) and `POST /api/v1/me/name` swaps it for another; no endpoint or screen takes a typed name.
Error tracking, alerts and privacy notice ([ADR-0023](docs/adr/0023-error-tracking-alerts-and-privacy-notice.md), set-up in [docs/alerts.md](docs/alerts.md)): Sentry (EU region only), off unless `SENTRY_DSN` (API) and `VITE_SENTRY_DSN` (web build) are set. API code reports through `app.reporter` (`src/platform/reporter.ts`), the SPA through `reportError` (`src/app/errorTracking.ts`); never send player ids, typed text or bound SQL values. A change to what is collected, who receives it or how long it is kept must also change `/privacy` (`src/screens/Legal/Privacy.tsx`) and `LEGAL_UPDATED`.
Bot protection ([ADR-0024](docs/adr/0024-bot-protection.md), set-up in [docs/bots.md](docs/bots.md)): `ORIGIN_SECRET` (the API refuses requests that don't come through the site; health checks exempt), Cloudflare Turnstile before a guest is created and before sign-in (`platform/botCheck.ts`, `data/api/botCheck.ts`; off unless both `TURNSTILE_*` are set; lets players in if Cloudflare is down), and league weeks held for a person to review (`packages/domain/src/leagueReview.ts`, `npm run leagues:review`). A new route that creates players or sends anything goes through the `botCheck` gate. The `/api` forward in `apps/web/vercel.json` is a `routes` entry, because `rewrites` can't add the secret. e2e answers must be paced or the week is held.
PWA ([ADR-0013](docs/adr/0013-pwa-and-native-path.md)): `vite-plugin-pwa` writes `sw.js` at build time (`apps/web/vite.config.ts`); it stores the app's own files only, never `/api`, questions or answers. `src/lib/appUpdate.ts` registers it and holds updates until the player is between rounds; `src/lib/install.ts` handles installing. Playwright blocks service workers except in `e2e/pwa.spec.ts` and `e2e/api/pwa.spec.ts`.
Player journey (branch `feat/player-journey`): the day reveal after a Daily closes, only to players who finished it, at least `DISTRIBUTION_MIN_COHORT` of them (`GET /api/v1/daily/reveal`, [ADR-0026](docs/adr/0026-day-reveal.md)); missed questions come back in Unlimited after 3 days, one per round (`missedToRevisit` in `@t10/domain`, [ADR-0027](docs/adr/0027-missed-questions-come-back.md)); daily reminders by web push (module `reminders`, `PUT`/`DELETE /api/v1/me/reminder`, hourly job, `public/push-sw.js`, imported by the generated service worker, [ADR-0028](docs/adr/0028-daily-reminders.md)), off unless all three `VAPID_*` are set; stored push endpoints must be on the push-service allow-list in `reminders/service.ts`.
Play more (branch `feat/play-more`, [ADR-0029](docs/adr/0029-play-more-and-catch-up.md)): `/play-more` holds Unlimited and catch-up on the last 3 Dailies (`catchUpDates` in `@t10/domain`, round mode `catchup`, `GET /api/v1/daily/catch-up`). A catch-up claims the same `daily_attempt` row as the Daily, so each level is played once ever; it never reaches `daily_progress`, streaks, leagues or the score curve. Code that means "today's Daily counts" checks `mode === 'daily'`; code that means "has a Daily date" checks `mode !== 'unlimited'`.
Read first: [docs/plan.md](docs/plan.md), [docs/adr/](docs/adr/), [PRD.md](PRD.md).

## Layout (npm workspaces, ADR-0008 §1)
- `apps/web`: the SPA (`@t10/web`). Paths below starting `src/` are relative to it. Host root directory is `apps/web`.
- `apps/api` (`@t10/api`): Fastify + Zod API (ADR-0008). Modules: `identity` (guest players, sessions, `/api/v1/me`, sign-in with Google, Apple or an emailed code `/api/v1/auth/{google,apple,email}/*`, each off without its settings, ADR-0019 and ADR-0022), `content` (question and daily tables, import, `/api/v1/categories`), `rounds` (server-side round engine, `/api/v1/rounds`, `/api/v1/me/history`, `/api/v1/me/import`), `progress` (Daily progress, streaks and stats, `/api/v1/daily/today`, `/api/v1/daily/distribution` (anonymous score counts and percentile, ADR-0017), `/api/v1/me/stats`, `/api/v1/me/percentiles` (final-day placement history, ADR-0017 §9), `/api/v1/daily/reveal` (ADR-0026)), `leagues` (weekly leagues scored from Daily points, `/api/v1/league`, ADR-0019; off unless `LEAGUES_ENABLED`), `reminders` (daily web-push reminders, `/api/v1/me/reminder`, ADR-0028; off unless `VAPID_*`), `jobs` (Postgres job queue and periodic tasks, ADR-0015; only `app.ts` wires it); `platform/` holds config, db, logging, rate limits and CSRF. Imports `@t10/domain` and `@t10/contracts` only. Env in `apps/api/.env.example`. Drizzle + `pg`: tables live in `src/modules/<module>/tables.ts` (drizzle-kit globs them; no platform barrel, because platform must not import modules), migrations in `apps/api/migrations/` (generated by drizzle-kit, committed, never edited once applied; triggers/grants as custom SQL migrations). Migrations run as a separate step (`db:migrate`), never on app boot.
- `packages/domain` (`@t10/domain`), `packages/content` (`@t10/content`: seed, categories, schedule, content-lint, scripts), `packages/contracts` (`@t10/contracts`).
- Root: `e2e/`, `playwright.config.ts`, `eslint.config.js`, `tsconfig.json` (project references). Run all commands from the root.

## Runtime
- Node 22 LTS (pin in `.nvmrc` and `package.json#engines`). Use `npm` (commit `package-lock.json`).

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on **port 5317** (`--strictPort`) |
| `npm run dev:api` | API dev server on **port 5318** (e2e uses **4318**) |
| `npm run test:api` | API tests (Fastify `inject`; also part of `test:unit`) |
| `npm run test:api:integration` | API integration tests against a Testcontainers Postgres (`apps/api/test/integration`). Needs Docker; skips with a message without it (`REQUIRE_DOCKER=1` makes it fail, as in CI). Not part of `verify:fast` |
| `npm run db:up` / `db:down` | Local Postgres via `docker-compose.yml` on **port 5319** (dev-only credentials `t10`/`t10`) |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` (owner role) |
| `npm run db:generate` / `db:check` | drizzle-kit: generate a migration from the schema / check migrations are consistent |
| `npm run content:import [-- --dry-run]` | Idempotent seed → DB import (`CONTENT_DATABASE_URL` or `DATABASE_URL`). Refuses to change a published `(id, contentVersion)`. Only `apps/api/scripts/loadContent.ts` reads `packages/content` |
| `npm run retention [-- --sessions\|--guests]` | ADR-0009 §7 retention: delete expired/revoked sessions and inactive guests (`DATABASE_URL`, `RETENTION_*`). The in-process job runner (ADR-0015) calls the same functions on a schedule |
| `npm run openapi:generate` / `openapi:check` | Write / drift-check `packages/contracts/openapi.json` |
| `npm run schedule:daily [-- --days N]` | Append days to `packages/content/src/daily-schedule.json` (ADR-0007 §4; never edits past entries). Always passes `--allow-draft`, so prototype entries may use draft questions. Easy draws only from questions labelled easy, and Medium and Hard share the rest ([ADR-0032](docs/adr/0032-easy-uses-easy-questions.md)); a question rests `min(60, floor(n/6) − 1)` days between uses in Easy and `min(60, floor(n/12) − 1)` in the others (ADR-0007 §4a) and a small pool is warned about. `--regenerate-from <date>` rewrites prototype days after today only (ADR-0007 §4b); staging republishes them via `content-import --promote-drafts --replace-future-days`. Staging also passes `--relabel`, so published questions follow the seed's category and difficulty (ADR-0018 §7) |
| `npm run staging:seed-buckets [-- --date D --players N --clear]` | Staging only (ADR-0017 §10): writes a synthetic Daily score curve into `daily_score_bucket` so a few testers see the curve. Needs `DEPLOY_ENV=staging`, `DATABASE_URL` and a database name ending `_staging`. `DISTRIBUTION_MIN_COHORT` (default 50, below 50 only outside production or on staging) lowers the minimum |
| `npm run report:questions [-- --md]` | Question-quality report for `packages/content` |
| `npm run content:verify [-- <drafts> --offline]` | Editorial pipeline (ADR-0014 §2, `packages/content/pipeline`): runs V1–V10 on drafts under `packages/content/drafts/` (or the given files), writes `<id>.report.json` beside each, leaves each `draft` or `needs-review` (never `verified`; claims of approval are overridden and reported) and appends to `packages/content/editorial-log.jsonl`. Makes network requests (sources, archive.org); `--offline` skips them, so nothing reaches `needs-review`. V9 (independent AI cross-check) is wired but has no provider yet |
| `npm run content:check-log [-- --base <ref>]` | Fails if `editorial-log.jsonl` has an edited or deleted line compared with the base ref (CI job `content-log`) |
| `npm run content:check-versions [-- --base <ref>]` | Fails if a question's prompt, rank hint, ranking or answers changed without a `contentVersion` bump, which the import on staging refuses (CI job `content-log`) |
| `npm run content:review` | Local review app (ADR-0014 §3, `packages/content/review`) on **127.0.0.1:5320** only: queue, quota, review with the four-item checklist (keys 1–4, A approve, R request changes, X reject), JSON edit. Approving appends to `questions.seed.json` and `editorial-log.jsonl`; refuses `NODE_ENV=production`. Reviewer name from `T10_REVIEWER` or the OS user. No new dependencies |
| `npm run screens` | Write screenshots to `docs/screens/` from a running `npm run preview` (`scripts/screenshots.mjs`) |
| `npm run lhci` | Lighthouse CI for `apps/web` (CI `lighthouse` job) |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | ESLint, zero warnings |
| `npm run test:unit` | Vitest (unit + component) |
| `npm run build` | Production build |
| `npm run e2e` | Playwright (mobile + desktop projects) against `vite preview` on **port 4317** |
| `npm run check:api-bundle` | Build `apps/web` in API mode to a temp folder and fail if any question prompt or answer is in it (part of `verify`) |
| `npm run e2e:api` | Playwright in API mode (`playwright.api.config.ts`, `e2e/api/`): web 4317 (`dist-api`) + API 4318 with the test clock on a fresh `t10_e2e` database in the local Postgres (5319, start it first). Loads the seed **promoted to verified (test data only)**. Not part of `verify`; CI job `e2e-api` |
| `npm run staging [-- --reset]` + `npm run dev:staging` | Local staging: API on **5318** with the real clock on a kept `t10_staging` database in the local Postgres (5319, start it first; `--reset` drops it), and the SPA in API mode on **5317**. Loads the seed **promoted to verified (not for production)**; refuses a non-local database host |
| `npm run build -w @t10/api` | esbuild bundle of the API to `apps/api/dist/bin/` (server, migrate, content-import, retention) for the image `apps/api/Dockerfile` (build from the root: `docker build -f apps/api/Dockerfile .`). Hosting: [ADR-0016](docs/adr/0016-hosting-vendor.md), `render.yaml` (staging API, Frankfurt), staging rewrite in `apps/web/vercel.json` |
| `npm run verify:fast` | typecheck + lint + unit. Run this in fix loops |
| `npm run verify` | verify:fast + build + check:api-bundle + e2e. **Run this before hand-off** |

New or changed tests must pass 5 runs in a row (`npx playwright test --repeat-each=5`, `npx vitest run` ×5).

**Docker** is required for `test:api:integration` and `db:up`. With colima instead of Docker Desktop, export `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock` and `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`. CI jobs: `verify` (OpenAPI drift + `verify`), `integration` (`db:check`, migrate an empty Postgres service, Testcontainers tests), `e2e-api` (Postgres service on 5319 + `e2e:api`), `content-log` (append-only editorial log), `image` (build the API image, Trivy scan: a fixable HIGH/CRITICAL fails, migrate, draft-promotion guard, staging import, boot in production mode), `audit`, `lighthouse` (`apps/web`).

## Architecture rules
- `packages/domain` is **pure TypeScript**: no React, DOM, `Date.now()`, `Math.random()` or storage. Inject `Clock` and seeded RNG.
- Layering: `screens → components / hooks / app`; `hooks → domain + data/repositories`; `domain → nothing`. Enforced by ESLint.
- Package boundaries (ADR-0008 §1, `eslint.config.js`, proven by `packages/content/test/import-boundaries.test.ts`): `packages/domain` → `zod` only; `apps/web` never imports `apps/api`, and imports `packages/content` only in `src/data`, `src/mocks`, `src/test` (the local data seam, removed in M5f); `apps/api/src` imports `domain` and `contracts`, never `content` or the SPA.
- Data access goes through `QuestionRepository` / `ProgressRepository` (async). Screens never touch `localStorage` directly.
- Screens read through `PlayerViews` (`src/data/views/`) and play through `RoundGateway` / `RoundSession` (`src/hooks/rounds/`), each with a local and an API implementation chosen by `DATA_SOURCE` (`src/data/source.ts`, a build-time constant so the unused side leaves the bundle). In API mode `app.clock` is the server clock and play URLs carry the server round id.
- API player-owned tables (anything referencing `player`, directly or via another owned table) cascade from `player` and are registered in `apps/api/src/playerData.ts` (export + delete, ADR-0009 §7). Fitness tests fail otherwise.
- Timer: derive remaining time from `endsAt`. Never decrement a counter.
- Every localStorage key is namespaced `t10:v<N>:`, wrapped `{ v, data }`, Zod-validated, with a migration when the shape changes.
- Answers that share a title are written `Title (year)` or `Title (what differs)`, with the plain title as nobody's alias; the matcher then counts the lowest-scoring one (ADR-0025). Content-lint `shared-title` enforces it.
- Question `id`s are immutable and never reused. `daily-schedule.json` is append-only; never edit past dates.
- New runtime dependency or change to a one-way-door decision (schema, matching, daily selection, storage format) → write an ADR in `docs/adr/NNNN-title.md`.

## Conventions
- TypeScript `strict`, no `any`, and no non-null `!` without a comment.
- Components: `PascalCase.tsx` + `PascalCase.module.css` + `PascalCase.test.tsx`, colocated. One screen per folder in `src/screens/`.
- Styling: CSS Modules + tokens in `src/styles/tokens.css`. No hard-coded colours, spacing or font sizes outside tokens.
- Mobile-first CSS. Desktop layouts at ≥ 1024 px are real layouts, not a stretched phone view.
- Accessibility: semantic HTML, visible focus, `aria-live` for feedback and timer milestones, respect `prefers-reduced-motion`, target WCAG 2.2 AA.
- Tests: domain is table-driven with Vitest. Screens use Testing Library queries by role/label. E2E uses `page.clock` for time and dates, with no `waitForTimeout`.
- Adding a category = an entry in `packages/content/src/categories.ts` + its questions appended to `packages/content/src/questions.seed.json` (validated by the Zod schema and content-lint). Nothing else should need to change.

## Agent etiquette
- Don't commit or push. Stop any server you start. Only use ports 5317 / 4317 (web), 5318 / 4318 (api) 5319 (local Postgres) and 5320 (review app, loopback only).
- Don't run destructive git or filesystem commands without confirmation.

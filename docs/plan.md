# Tengle — Delivery Plan (front-end prototype, then backend)

## Status (2026-12-18)

| Milestone | State | Evidence (commit) |
|---|---|---|
| M1–M4 prototype (SPA, local data, Daily, Unlimited, timers, skip-return, results, history, share) | Done | `3fa2b22` and earlier |
| M5a repo split, API skeleton, CI | Done | `1765090`, `60ce08c`, `616a144` |
| M5b content schema, migrations, import | Done | `8ce7c35`, `cb7fbf3` |
| M5c guest identity, sessions, CSRF, rate limits, export and delete | Done | `d2b880d`, `9753fe9` |
| M5d round engine and answer API | Functionally complete after the 2026-12-18 review: the sweeper (ADR-0010 §4) and `GET /api/v1/rounds/:id/results` (§8) are in. Still missing: the 20-player load test with p95 evidence in `docs/evidence/` | `6802f0b`, `9e3bffa`, plus the review commit (uncommitted at time of writing) |
| M5e daily, streaks, history and stats API | Done, uncommitted. Part 1: job runner (ADR-0015), `daily_progress` / `player_streak` written by the Daily finaliser, `GET /api/v1/daily/today`, `GET /api/v1/categories`, `round_finished` outbox job, in-process retention and partition jobs. Part 2: `GET /api/v1/me/history` (keyset cursor), `GET /api/v1/me/stats` (`computeStats` over server rounds), `POST /api/v1/me/import` (ADR-0009 §6, re-scored, idempotent) | — |
| M5f SPA on the API | Steps 1–4 done, uncommitted. (1) `src/data/source.ts` (`VITE_DATA_SOURCE`), `src/data/api/` (typed client with retries, server clock offset, ordered action queue), Vite `/api` proxy. (2) Screens read through `PlayerViews` (`src/data/views/`); `/me/stats` gains `dailiesCompleted`, `/rounds/:id/results` gains `startedAt`, `durationMs`, `pausedMs`. (3) Rounds through `RoundGateway` / `RoundSession` (`src/hooks/rounds/`): optimistic skip/go-to/continue/finish, "Checking…" while an answer is scored, same-key retries ("Reconnecting…"), adoption of the server's round on 409, EXPIRE with the draft, server clock for timers; play URLs carry the server round id. (4) One-time history import offer on Home (ADR-0009 §6); `npm run check:api-bundle` (in `verify`) proves no prompt or answer ships in the API build; `npm run e2e:api` + CI job `e2e-api` (14 tests × 2 projects, 5× green); Lighthouse passes in both modes. **Not done: the default flip to `api`.** It waits for verified content and a published schedule (the importer publishes neither drafts nor prototype days, so API mode has no Daily and no Unlimited today) and for an API deployment behind the SPA's origin. Meanwhile `npm run staging` + `npm run dev:staging` play API mode locally against the drafts promoted to verified (`apps/api/scripts/promoteDrafts.ts`, shared with the e2e server; local database only). Known gap: in API mode the draft is not kept across a reload | — |
| Hosting (ADR-0016) | Vendor proposed: Vercel (site) + Render Frankfurt (API, Postgres 17). Done, uncommitted: API image (`apps/api/Dockerfile`, esbuild bundle), `render.yaml` (staging, deploys after CI passes, pre-deploy migrate + guarded draft import), staging-only `/api` rewrite in `apps/web/vercel.json`, CI `image` job. Waiting on: the Render service and staging Vercel project (owner), then the ADR-0016 §5 trial and the M5c device tests | — |
| M6a `content:verify` (ADR-0014) | Done, uncommitted: `packages/content/pipeline` (checks V1–V8 and V10, V9 pluggable with no provider yet), shared `src/lint.ts` (the bank lint rules, run on every seed question), `retired-ids.json` (the six audit retirements), `provenance` on the question schema (editorial, not in the content hash), append-only `editorial-log.jsonl` with CI guard. Tested live on three seed questions: sources fetched and archived, self-approval overridden. Not yet: DB `question.provenance` is not written by the importer | — |
| Schedule | Extended to 2027-03-07 (90 days, all `prototype`). The prototype Daily no longer ends on 2027-01-06 | — |
| M6b local review app (ADR-0014 §3) | Done, uncommitted: `packages/content/review` (`npm run content:review`, 127.0.0.1:5320, loopback only, no new dependencies). Queue, quota, review with checklist, request changes, reject, JSON edit. Axe clean on all three views; keyboard-only approve verified | — |
| M11 Daily score distribution (ADR-0017) | M11a (`packages/domain/src/stats/distribution.ts`), M11b (`daily_score_bucket`, migrations 0013–0014, finaliser write, `progress.reconcile_buckets` job) M11c (`GET /api/v1/daily/distribution`, contracts, OpenAPI) and M11d (`ScoreCurve`, `PlayerViews.distribution()`, on the Daily round results and summary) done, uncommitted. M11e (`GET /api/v1/me/percentiles`, `PercentileTrend` on Stats, `Top P%` in the share text) done, uncommitted; the threshold review waits for real data | — |
| Sign-in and weekly leagues (ADR-0019) | Built and off by default: Google sign-in linked to the guest, `leagues` module (migrations 0017–0018), League screen. Waiting on: a Google OAuth client, `LEAGUES_ENABLED`, and the ADR-0019 checks before a public opening | — |
| More ways to sign in (ADR-0022, ADR-0042) | Built and off by default: Facebook (migration 0042), Apple, a code by email, and adding a second login (migrations 0021–0022). Waiting on: a Meta developer app, an Apple developer membership, and a Brevo account | — |
| Bot protection (ADR-0024) | Built: the API accepts only the site (`ORIGIN_SECRET`) and a Cloudflare bot check (`TURNSTILE_*`), both off until set; suspicious league weeks held for review (migrations 0023–0024). Waiting on: the set-up steps in `docs/bots.md` (owner) | — |
| M6c drafting; M7–M10 PWA, launch, native | Not started | — |

- Seed content: 126 questions in `packages/content/src/questions.seed.json`, all `draft`. The launch gate needs 1,080 verified (M8).
- ADRs 0008–0011 are still marked **Proposed** although M5a–M5d implement them. ADRs 0012–0014 are Proposed and not yet implemented. ADR-0015 (background jobs) is Proposed and implemented by M5e part 1. Changing a status is a decision for the owner.
- The working tree has uncommitted changes to about 70 files under `apps/api`, `apps/web` and `.github` (not in any commit above). Check these before relying on the commit list.

## Scope

Browser trivia game. Round = 6 questions, one non-pausing timer whose length depends on difficulty (**180 s for Easy, Medium, Hard and Mixed**; Daily total 540 s), one locked free-text answer per question. Skipped questions can be revisited while time remains ([ADR-0006](adr/0006-difficulty-timers-and-skip-return.md)). Answer at position N of the question's top 10 scores N points; anything else scores 0. Max 60 per round, 180 per Daily.
Modes: **Daily** (Easy/Medium/Hard rounds, identical for all players on a Europe/London date, any order, no replay, streak, share; [ADR-0007](adr/0007-daily-reset-europe-london-and-any-order.md)) and **Unlimited** (pick categories and difficulty, Mixed 180 s, optional untimed Relaxed mode, replay).
Product source of truth: [PRD v1.1](../PRD.md).
**In scope now:** React + TypeScript + Vite SPA, mock question data in the bundle, localStorage persistence.
**Out of scope (prototype, M1–M4):** backend, accounts, leaderboards, anti-cheat. The design keeps a seam for a later Postgres/API (see [ADR-0004](adr/0004-state-and-persistence.md)). **M5** adds the backend MVP ([ADR-0008](adr/0008-backend-architecture.md) to [ADR-0011](adr/0011-data-model.md)). **M6** editorial pipeline ([ADR-0014](adr/0014-content-editorial-workflow.md)), **M7** PWA ([ADR-0013](adr/0013-pwa-and-native-path.md)), **M8** launch readiness at 10k DAU ([ADR-0012](adr/0012-scale-and-capacity.md)), **M9/M10** native store apps behind a decision gate. Order across tracks: [Delivery order after M4](#delivery-order-after-m4-risk-ordered).

Related: [ADRs](adr/) · [Brief critique](brief-critique.md) · [AGENTS.md](../AGENTS.md)

## Quality drivers (measurable)

| Driver            | Target                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Timer fairness    | Timer derived from `endsAt` timestamp; drift < 250 ms vs wall clock, survives tab throttling and reload                            |
| Input latency     | Submit → feedback chip visible < 100 ms (local matching, ≤ ~40 candidates)                                                         |
| Matching accuracy | 0 known false positives in the content-lint suite; documented typo tolerance ([ADR-0002](adr/0002-answer-matching.md))             |
| Daily determinism | Same Europe/London date key → same 18 pinned `{ id, contentVersion }` refs for every build that contains that date in the schedule |
| Resilience        | Corrupt/old localStorage never crashes the app; bad keys reset individually                                                        |
| Responsive        | Usable at 320 px width; dedicated desktop layout ≥ 1024 px (not a stretched phone)                                                 |
| Accessibility     | WCAG 2.2 AA for everything except the essential round timing (see critique #13)                                                    |
| Bundle            | Initial JS < 150 kB gzip (estimate/budget, measure in M1)                                                                          |

## Stack

Choose the latest stable versions at scaffold time and check each package's `engines`.

| Concern              | Choice                                                                                                                  | Alternatives considered                        | Why this one                                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime              | **Node 22 LTS**, pinned in `.nvmrc` + `engines`                                                                         | Node 20 (installed locally, v20.19.5), Node 24 | Node 20 reached end of life in April 2026. 22 is the conservative LTS that current Vite supports. The designer creates `.nvmrc` during scaffold                                    |
| Build                | **Vite** (`react-ts` template)                                                                                          | Next.js, CRA                                   | Static SPA, no server rendering needed. Fast and boring                                                                                                                            |
| UI                   | **React + TypeScript (`strict`)**                                                                                       | —                                              | Given                                                                                                                                                                              |
| Routing              | **React Router** (declarative/library mode, `createBrowserRouter`)                                                      | TanStack Router, hash router                   | Most widely known and fine for 10 screens. Needs an SPA fallback on the host. Switch to `createHashRouter` if the host can't rewrite                                               |
| State                | **Pure TS domain reducers + React Context**. Repositories are injected via context                                      | Zustand, Redux Toolkit                         | Game state is one small state machine per round. A pure reducer is trivially unit-testable and has no dependency. Zustand can be added later if prop drilling hurts (two-way door) |
| Styling              | **CSS Modules + CSS custom-property design tokens** (`src/styles/tokens.css`)                                           | Tailwind, CSS-in-JS                            | Zero runtime cost, gives the designer full control, and tokens are themeable. Tailwind is viable but adds a config dialect. Designer may override with an ADR                      |
| Validation           | **Zod** at trust boundaries (localStorage reads, question bank)                                                         | Hand-written guards, Valibot                   | One schema gives runtime validation and TS types. The same schemas validate API payloads later                                                                                     |
| Unit/component tests | **Vitest + React Testing Library + jsdom**                                                                              | Jest                                           | Shares Vite config, fast                                                                                                                                                           |
| E2E                  | **Playwright**: projects `mobile` (Pixel 7) and `desktop` (Chromium 1280×800). Uses `page.clock` for timer/date control | Cypress                                        | Built-in clock mocking and device emulation                                                                                                                                        |
| Lint/format          | ESLint flat config + typescript-eslint + react-hooks + jsx-a11y, Prettier                                               | Biome                                          | Ecosystem default. Biome is fine too (two-way door)                                                                                                                                |

No other runtime dependencies without an ADR.

## Folder structure

Current layout (after the M5a workspace split). `apps/web` is the SPA, `apps/api` the backend.

```
apps/web/src/     # app/, screens/ (one folder per screen), components/, hooks/, lib/, storage/, styles/, data/ (local seam), mocks/, test/
apps/api/src/     # app.ts, server.ts, platform/ (config, db, logging, rate limits, CSRF), modules/{identity,content,rounds}
apps/api/migrations/  # drizzle-kit output and custom SQL, committed, never edited once applied
packages/domain/src/  # pure TypeScript: round/ (reducer), matching/, daily/, stats/, scoring, share, quality
packages/content/src/ # questions.seed.json, categories.ts, daily-schedule.json, dailySchedule.ts
packages/contracts/   # Zod API contract, openapi.json
e2e/              # Playwright specs
scripts/          # screenshots.mjs
docs/             # plan, ADRs, PRD companion docs
```

### Prototype layout (M1–M4, historical)

Kept for reference. Paths were relative to the pre-split `src/`.

```
src/
  app/            # router, providers (repositories, settings), AppShell layout
  screens/        # one folder per screen: Home, Daily, UnlimitedSetup, RoundIntro,
                  #   Gameplay, AnswerFeedback (state component), RoundResults,
                  #   DailySummary, Stats, HowToPlay  -> Screen.tsx + Screen.module.css + Screen.test.tsx
  components/     # design-system primitives (Button, Card, TimerRing, AnswerInput, RankBadge, Chip, Dialog, ...)
  styles/         # tokens.css, global.css, breakpoints
  domain/         # PURE TS, no React/DOM: types, scoring, matching/, round/ (reducer), daily/, stats/
  data/
    questions.seed.json  # all mock questions (Zod-validated at load and in content-lint)
    categories.ts # category registry (id, label, icon, order) — add a category = add entry + append its questions to questions.seed.json
    daily-schedule.json  # generated, append-only, pins { id, contentVersion } (ADR-0003, ADR-0007; M4b)
    repositories/ # interfaces + local implementations (QuestionRepository, ProgressRepository)
  storage/        # versioned localStorage adapter + migrations
  hooks/          # useCountdown(endsAt), useRound, useDaily, ...
  test/           # vitest setup, fixtures, builders
e2e/              # Playwright specs + fixtures
scripts/          # generate-daily-schedule.mjs (M4b), question-report.mjs, screenshots.mjs
docs/             # plan, ADRs, architecture
```

Dependency rule: `screens → components, hooks, app`; `hooks → domain, data/repositories`; **`domain` imports nothing from React, `data`, or `storage`**. Enforce with `eslint-plugin-boundaries` or `no-restricted-imports`.

## Routes

`/` Home · `/daily` · `/unlimited` · `/play/:roundId/intro` · `/play/:roundId` (Gameplay + feedback state) · `/play/:roundId/results` · `/daily/:date/summary` · `/stats` · `/how-to-play`.
Answer feedback is a **state inside Gameplay**, not a route ([ADR-0005](adr/0005-answer-feedback.md)). M1 still builds it as a standalone component with a story-like preview route `/dev/feedback` (dev only).

## Milestones (risk-ordered; each = one delegation)

The riskiest technical unknowns are matching quality and timer/reload fairness. M2a covers both, is pure TS, and **can run in parallel with M1**.

### M1 — Scaffold, design system, all 10 screens (static/mock state) · owner: Product Designer

- Vite scaffold, `.nvmrc`, scripts below, ESLint/Prettier, Vitest + Playwright configured with both projects.
- Tokens + primitives. All 10 screens render from typed mock view-models (no game logic). Mobile-first, with distinct desktop layouts ≥ 1024 px. Covers empty, completed, and error states (e.g. Daily already done, no stats yet).
- **Accept:** every route renders on mobile and desktop. Playwright smoke test visits all routes on both projects, with no console errors and no horizontal overflow at 320 px. axe check has no serious violations. `npm run verify` is green.

### M2a — Domain core (pure TS) · owner: builder

- Zod question schema ([ADR-0001](adr/0001-question-data-schema.md)), seed content (≥ 12 categories × 3 difficulties × 2 questions to start), content-lint test.
- Matching ([ADR-0002](adr/0002-answer-matching.md)), scoring, round reducer with deadline timer, daily schedule generator + selector ([ADR-0003](adr/0003-daily-question-selection.md)), stats aggregation.
- **Accept:** ≥ 95% line coverage on `src/domain`. Table-driven matching tests include false-positive cases. The reducer is tested for skip, expiry auto-submit, and reload-resume. The schedule is deterministic.

### M2b — Wire gameplay end to end · owner: builder

- Hooks connect screens to the domain. `useCountdown(endsAt)`. Feedback chip. Round results reveal. Unlimited setup → play → replay.
- **Accept:** e2e plays a full Unlimited round with `page.clock`: correct answers, typos, wrong answers, skips, and expiry while typing. The score equals the expected value.

### M2c — Daily, persistence, stats, share · owner: builder

- Versioned storage + migrations ([ADR-0004](adr/0004-state-and-persistence.md)), daily completion/no-replay, streak, midnight rollover, resume-after-reload, Stats screen from real data, share (Web Share API → clipboard fallback).
- **Accept:** e2e covers: complete all 3 Daily rounds → summary + share text; reload mid-round resumes with the correct remaining time; replay is blocked; streak increments across a mocked date change and resets after a missed day; corrupt storage recovers.

### M3 — Difficulty timers + skip-return ([ADR-0006](adr/0006-difficulty-timers-and-skip-return.md)) · owner: builder (M3c: Product Designer for visuals)

The riskiest part is the stored-data migration (one-way door), so it goes first.

- **M3a — Domain + storage (pure TS).** Duration table, slot/`current` reducer with `SKIP`/`GOTO`/`EXPIRE`/`FINISH`, `nextPending`, finalised records in question order, `resumeRound` invariant checks, per-key storage versions + v1→v2 migrations, stats time used/left.
  **Accept:** ADR-0006 unit and storage test cases 1–16 pass. The property test runs ≥ 500 seeded action sequences with invariants held. Coverage on `src/domain` ≥ 95%. Frozen v1 fixtures migrate with zero corrupt backups.
- **M3b — Gameplay wiring.** `hooks/game.ts` restore/start, Gameplay driven by `current`, Skip disabled on the last pending question, End-round dialog, `TimerRing` uses `durationMs`, chip rules from ADR-0005 (amended).
  **Accept:** ADR-0006 e2e cases 19–23 pass on mobile and desktop.
- **M3c — Interactive dots + copy.** `ProgressDots` nav/list with skipped-only buttons (≥ 24 px target), copy on Home/HowToPlay/RoundIntro/Stats/Results.
  **Accept:** ADR-0006 cases 17, 18, 24, 25. axe has no serious violations. No horizontal overflow at 320 px.
- **Confirmed (PRD v1.1):** Mixed = 90 s (180 s since 2026-12-26, ADR-0020); `FINISH`/"End round" in timed and relaxed rounds; Relaxed is Unlimited only.

### M4 — Prototype gaps against PRD v1.1 · owner: builder (M4e: Product Designer for the card visuals)

Ordered by dependency: M4b pins `contentVersion`, so M4a goes first. M4c–M4f are independent after that.

- **M4a — Question metadata aligned to PRD §8.2.** Zod schema `schemaVersion: 2`: add `contentVersion` (integer ≥ 1, bump on any change to answers, aliases, ranking or prompt); rename `sources[].accessedOn` → `sourceRetrievedOn`, `ranking.asOf` → `rankingEffectiveDate`, `verification.status` → `approvalStatus` (same values). Rewrite `questions.seed.json` in place; no runtime migration, because stored data references question ids only. Update `quality.ts`, content-lint, `question-report.mjs`. Record as an ADR-0001 addendum (one-way door).
  **Accept:** content-lint green; every question has `contentVersion: 1`; no reference to the old field names in `src/` or `scripts/`; stored v2 rounds still load.
- **M4b — Europe/London daily key, any order, committed schedule** ([ADR-0007](adr/0007-daily-reset-europe-london-and-any-order.md)). `dailyKeyFromInstant`, `nextDailyResetAt`, `useToday` re-check at reset, `scripts/generate-daily-schedule.mjs --allow-draft`, `src/data/daily-schedule.json` (30 days), `getDaily` reads it, streak over Daily keys, no difficulty gating.
  **Accept:** ADR-0007 test list; e2e with `timezoneId: 'America/New_York'` and `page.clock` at 23:30 UTC in BST shows the next London date; the generator refuses to change an existing entry.
- **M4c — Results breakdown.** Round results show correct / incorrect / skipped counts and time taken. Correct = points > 0; incorrect = submitted with 0 points (extra, none, ambiguous); skipped = skipped or unanswered at finish. Time taken uses ADR-0006 `timeUsed`; Relaxed shows elapsed time, labelled untimed.
  **Accept:** component test per count type; e2e asserts counts and time for a scripted Unlimited round.
- **M4d — Round history in Stats (FR-016).** Newest-first list of finished rounds from `history` + `daily`: date, mode, difficulty, Relaxed label, score / 60, time taken; links to the round's results when stored. Empty state when none.
  **Accept:** Testing Library by role (list, link); e2e: play 2 rounds, both listed in order; axe clean; no overflow at 320 px.
- **M4e — Share card for any round.** One spoiler-free share builder for a Daily round, the Daily summary and an Unlimited round: mode, difficulty (or Mixed), score, Europe/London date, completion indicator, brand name + URL; Relaxed labelled. No answer text or ranks of answers (critique #12). Web Share API → clipboard fallback (existing).
  **Accept:** pure unit tests on the builder for all three kinds; e2e share from Results and Daily summary with the clipboard stubbed.
- **M4f — "Not played" states.** Home and Daily summary show unplayed difficulties as "Not played", never `0`; the combined total shows played rounds only ("x / 180 · n of 3 played").
  **Accept:** component tests for 0, 1, 3 played; a played round that scored 0 shows `0`, not "Not played".

### M5 — Backend MVP (Node + TS modular monolith, Postgres)

Design: [ADR-0008](adr/0008-backend-architecture.md) (architecture), [ADR-0009](adr/0009-guest-identity-and-sessions.md) (identity), [ADR-0010](adr/0010-server-authoritative-rounds.md) (rounds), [ADR-0011](adr/0011-data-model.md) (data model). Each sub-milestone is one builder delegation.

**Order and risk.** Dependencies fix the order `M5a → (M5b ∥ M5c) → M5d → M5e → M5f`. Within it, the riskiest assumptions come first: M5a proves the repo split doesn't break the prototype; M5b proves content immutability end to end; **M5d is the highest-risk milestone** (deadline, grace, idempotency, concurrency) and gets the strictest gate. The hosting pattern is decided (ADR-0012); the **vendor** must be chosen before M5c finishes (the Safari cookie check needs a real deploy).

**Amendments (2026-12-08, ADR-0012/0013/0014)** folded into the sub-milestones below:

- M5b: `question.provenance jsonb` (ADR-0014 §6).
- M5c: `player_session.transport`, `client`, `app_version` columns (bearer path not built). Add the **installed iOS PWA device test**: does a Home Screen web app share the Safari cookie? Result recorded in `docs/evidence/`; decides whether M7c is needed.
- M5d: `daily_attempt` table; `round_action` weekly partitions from its first migration, `t10_maint` role, lock-first idempotency lookup (ADR-0010 §3 amended). No session state outside transactions (pooler-ready, ADR-0012 §6).
- M5e: `job` table and runner (library choice needs an ADR), `round_finished` job in finalisation, `round (finished_at)` index.
- M5f: one `apiClient` with pluggable auth transport and `VITE_API_BASE`; `platform` port in `src/lib/` (share, clipboard, haptics, install, push); share URLs from `PUBLIC_ORIGIN` (ADR-0013 §4).

**Prototype stays deployable throughout.** `apps/web` builds with `VITE_DATA_SOURCE=local` (default) until M5f flips it. Each milestone's gate includes the full existing `npm run verify`.

**Ports.** Web 5317 (dev) / 4317 (preview, e2e) unchanged. API 5318 (dev) / 4318 (e2e). Local Postgres (docker compose) 5319. Integration tests use Testcontainers on random ports. Docker is required for integration and e2e.

| # | Delivers | Depends on | Risk |
|---|---|---|---|
| M5a | Workspaces split, API skeleton, CI | — | High (touches every path) |
| M5b | Content and daily schema, migrations, content import | M5a | Medium (one-way-door schema) |
| M5c | Guest identity, sessions, CSRF, rate limits, export and delete | M5a | Medium (cookie behaviour per browser) |
| M5d | Round engine and answer API | M5b, M5c | **Highest** |
| M5e | Daily, streaks, results, history and stats API | M5d | Medium |
| M5f | Frontend on `ApiRepository`, localStorage import, e2e against the API | M5e | Medium |

#### M5a — Repo split, API skeleton, CI · owner: builder

- npm workspaces: move the SPA to `apps/web`, `src/domain` to `packages/domain`, create `packages/contracts` and `packages/content` (seed, categories, schedule, content-lint, generator). No behaviour change.
- `apps/api`: Fastify with Zod type provider, `platform/config.ts` (Zod-validated env, `.env.example`), pino with redaction, RFC 9457 error handler, `GET /healthz`, `GET /readyz`, OpenAPI generation to `packages/contracts/openapi.json`, injectable `Clock` and the test-only clock endpoint (refused in production).
- Drizzle + `pg` wired with an empty first migration; docker compose for local Postgres; Testcontainers harness.
- Lint boundaries per ADR-0008 §1. CI per ADR-0008 §7. Host root directory → `apps/web`. Update `AGENTS.md` (layout, ports, commands, Docker).
- **Accept:** `npm run verify` green with the same unit and e2e test counts as before the split; a preview deploy of `apps/web` serves the prototype unchanged; integration test boots the API against a Testcontainers Postgres and gets `200` from `/readyz`; OpenAPI drift check fails when a schema changes without regenerating; a fixture import from `apps/web` into `packages/content` fails lint.

#### M5b — Content schema, migrations, import · owner: builder (database engineer review)

- Tables `category`, `question`, `question_version`, `question_answer`, `question_answer_alias`, `daily_challenge`, `daily_challenge_question`, `content_release`; roles `t10_owner` / `t10_content` / `t10_app`; insert-only triggers (ADR-0011).
- `npm run content:import [--dry-run]` per ADR-0011 §Content migration. `content` module repository that returns domain `Question` objects by `(id, contentVersion)` with an in-process cache.
- `db` CI job: migrate empty DB, `drizzle-kit check`, import dry run.
- **Accept:** fresh migrate + `drizzle-kit check` clean; import twice → second run is a no-op; changing a prompt without bumping `contentVersion` aborts; `UPDATE`/`DELETE` on `question_version` and `daily_challenge_question` raises for every role; `prototype: true` schedule entries are skipped; every seed question round-trips (`repo.get(id, v)` deep-equals the Zod-parsed seed).

#### M5c — Guest identity and sessions · owner: builder

- Tables `player`, `player_session`, `player_profile`. `ensurePlayer` on writes, `__Host-t10_sid` cookie with hashed token, sliding expiry, CSRF checks (JSON-only, `Sec-Fetch-Site`/`Origin`), `@fastify/rate-limit` per ADR-0009 §4.
- `GET /me`, `PATCH /me/profile`, `DELETE /session`, `GET /me/export`, `DELETE /me`; jobs for expired sessions and inactive guests.
- **Accept:** integration tests: first write creates exactly one player, reads never do; cookie attributes asserted; cross-site and `text/plain` POSTs rejected; DB holds only token hashes; limits return `429` with `Retry-After`; `DELETE /me` leaves zero rows for the player in every player-owned table; export contains every player-owned row. Manual check on a real Safari device against the preview deploy that the cookie survives 8 days (recorded in `docs/evidence/`).

#### M5d — Round engine and answer API · owner: builder (test engineer for concurrency suite)

- Tables `round`, `round_question`, `round_answer`, `round_action`. `POST /rounds`, `GET /rounds/:id`, `POST /rounds/:id/actions`, `GET /rounds/:id/results` per ADR-0010 §1–§5 and §8, server-side matching, grace (`SUBMIT_GRACE_MS`), idempotency, `stale_position`, sweeper with `SKIP LOCKED`.
- **Accept:** ADR-0010 tests 1–7 and 9 pass 5× in a row; property test: for ≥ 500 seeded action sequences the persisted state equals the pure reducer's state; leakage fitness test green; scripted load of 20 concurrent players locally gives p95 action latency < 150 ms (**estimate** target, recorded in `docs/evidence/`).

#### M5e — Daily, streaks, results, history API · owner: builder

- Tables `daily_progress`, `player_streak`. Finalisation hooks (ADR-0010 §5–§6), `GET /daily/today`, `GET /me/history` (cursor), `GET /me/stats` (reusing `packages/domain` stats), `GET /categories`, `POST /me/import` (ADR-0009 §6).
- **Accept:** ADR-0010 test 8 (out-of-order finish, DST dates, gaps, imports ignored); unplayed difficulties are `null`, a played 0 is `0`; history pagination is stable under concurrent inserts; `/me/stats` equals `computeStats` over the same rounds; import re-scores from `input`, is idempotent, and never touches streaks or Daily attempts.

#### M5f — Frontend on the API, import, e2e · owner: builder (Product Designer for import and error copy)

- `ApiQuestionRepository` / `ApiProgressRepository` plus a `RoundGateway` seam in `hooks/game.ts` (local implementation wraps today's reducer so `VITE_DATA_SOURCE=local` keeps working). Server clock offset for the timer display, ordered action queue with idempotent retries, optimistic `nextPending` with reconciliation, "Checking…" chip state, `stale_position` handling.
- In API mode the bundle excludes `packages/content`. One-time import prompt for prototype history. Error and offline states.
- E2E suites run against web (4317) + API (4318) + Postgres; server time via the test clock, browser time via `page.clock`.
- **Accept:** every existing e2e spec passes in API mode on mobile and desktop, 5×; API-mode build output contains none of a sample of canonical answers; reload mid-round resumes with the server's `endsAt`; dropped response + retry never double-scores; a second browser context replaying a finished Daily gets "already played"; import e2e from frozen v2 localStorage fixtures shows rounds labelled Imported and doesn't re-prompt; Lighthouse budgets still met. Then flip the default to `api`.

Every new or changed test must pass 5 consecutive runs (`--repeat-each=5` for Playwright) before hand-off.

## Delivery order after M4 (risk-ordered)

The launch critical path is **content volume**, not code: production needs ≥ 1,080 human-verified questions and all 126 seed questions are drafts (ADR-0011, ADR-0014 §8). So the editorial track starts now, in parallel with the backend. PWA work waits for the API (M5f) except its riskiest unknown, the iOS installed-app cookie test, which runs inside M5c.

| Order | Milestone | Track | Depends on | Risk retired |
|---|---|---|---|---|
| 1 | **M6a–b** Editorial pipeline + local review app | Content | `packages/content` (M5a) or today's `src/data` | Reviewer throughput (highest schedule risk) |
| 1 | **M5a–f** Backend MVP | Platform | — | Fairness, idempotency, identity |
| 2 | **M6c** AI drafting at volume to the beta gate (540 verified) | Content | M6a–b | Draft quality, first-pass approval rate |
| 3 | **M7a–c** PWA | Client | M5f | Install, offline shell, push opt-in, iOS identity continuity |
| 4 | **M8** Launch readiness (Stage 1) | Platform | M5f, M7a, M6c at 1,080 | Capacity, DR, privacy, analytics |
| 4 | **M11** Anonymous Daily score distribution | Platform + Client | M5f (API mode), verified content for non-prototype days | Global competition without accounts, handles or moderation |
| 5 | **M6d** Post-publish content feedback | Content | M5e | Alias gaps, wrong answers |
| 6 | **M9** Native decision gate (document only) | Product | Post-launch data | Spending on store apps without evidence |
| 7 | **M10** Capacitor builds | Client | M9 = go | Store review, bearer sessions, native push |

### M6 — Editorial pipeline ([ADR-0014](adr/0014-content-editorial-workflow.md)) · owner: builder (content strategist for prompts and source policy)

- **M6a — `content:verify`.** Node pipeline reusing the domain schema, `normalize`, `matchAnswer`, `quality.ts`: checks V1–V10, `<id>.report.json`, `retired-ids.json`, `provenance` field, append-only `editorial-log.jsonl` with a CI guard. Network checks only in this command, never in CI lint.
  **Accept:** table-driven tests per check with fixture drafts (pass and fail for each blocking check); a draft with a hallucinated URL is blocked; a model-supplied `verified` status is forced to `draft`; CI fails on an edited log line.
- **M6b — Local review app.** `npm run content:review` on 127.0.0.1:5320 (in `AGENTS.md`), refuses production. **Done.** Queue, Review (checklist items 1, 3, 8, 10, evidence beside each rank, Approve/Request changes/Reject/Edit), Quota screen, review timing.
  **Accept:** Approve disabled until all four checklist items are ticked; approving appends a schema-valid question to `questions.seed.json` and a log line; editing a published question bumps `contentVersion`; server bound to loopback only (test); axe clean.
- **M6c — Drafting at volume.** `content:draft` with versioned prompts per category × difficulty, quota-driven batches.
  **Accept:** ≥ 540 verified, balanced ≥ 30 per category × difficulty cell; first-pass approval and median review time reported weekly (`docs/evidence/`). Public launch needs 1,080 (M8).
- **M6d — Post-publish feedback.** Weekly report from `round_answer`: top unmatched inputs, skip rate, average points, matched-rank distribution per question.
  **Accept:** report runs against a replica or export, never the primary; output feeds alias edits as new content versions.

### M11 — Daily score distribution ([ADR-0017](adr/0017-daily-score-distribution.md)) · owner: builder (Product Designer for the curve)

Anonymous "where you placed" histogram and percentile after a Daily, for guests too. Named boards, friends and leagues are separate ADRs.

- **M11a — Domain.** `packages/domain/src/percentile.ts` (mid-rank percentile, cohort thresholds 50 and 500, band text), table-driven tests: empty, one player, all tied, all zeros, 0 and max score. *Acceptance:* pure, no `Date`/`Math.random`.
- **M11b — Storage and writes.** `daily_score_bucket` table and migration (`apps/api/src/modules/progress/tables.ts`), upsert in the Daily finaliser transaction (difficulty rows, and `combined` when the third difficulty completes), `playerData.ts` exemption with its fitness test, daily reconcile job (ADR-0015). *Acceptance:* integration tests: counts equal `daily_progress`, no double count on a retried finalisation, a prototype day is excluded.
- **M11c — API.** `GET /api/v1/daily/distribution`, contracts, `openapi.json`, rate limit and cache header. *Acceptance:* below 50 finishers `buckets` and `percentile` are null; future dates refused; `you` never exposes other players.
- **M11d — SPA.** `ScoreCurve` (SVG, tokens, text summary, data table), `PlayerViews.distribution()` (API and a local null implementation), shown on Daily results. *Acceptance:* axe clean, no overflow at 320 px, nothing rendered in local mode, e2e with seeded buckets.
- **M11e — Done in the tree (ADR-0017 §9):** percentile history for final days and a `Top P%` share line. The threshold review needs a week of real data; what to look at is in ADR-0017 §9.

### M7 — PWA ([ADR-0013](adr/0013-pwa-and-native-path.md)) · owner: builder (Product Designer for install, offline and reminder UI)

- **M7a — Manifest, service worker, install, in-app deletion.** **Built** (ADR-0013, amendment 2026-12-23); tests on real phones are still to do. `vite-plugin-pwa`; offline shell only; API never cached by the SW; update prompt outside rounds; install guidance (Chromium prompt, iOS sheet); Profile → Delete account and Export.
  **Accept:** e2e (Chromium): offline navigation shows the offline state; no `/api/` response in Cache Storage after a full round; update prompt never appears on `/play/*`; deletion e2e leaves the player with an empty profile; Lighthouse budgets hold.
- **M7b — Web Push reminders.** `push_subscription`, VAPID, opt-in from a tap, daily reminder and streak-at-risk jobs with jitter, `404/410` cleanup.
  **Accept:** integration tests for subscribe, unsubscribe, cleanup, one push per player per day; manual test on an installed iOS app and Android Chrome recorded in `docs/evidence/`.
- **M7c — Device transfer code** (only if the M5c device test shows separate cookie jars). ADR-0009 §8.
  **Accept:** code single-use, expires at 10 min, rate-limited; claimed session reads the same streak; manual iOS Safari → installed app test.

### M8 — Launch readiness, Stage 1 ([ADR-0012](adr/0012-scale-and-capacity.md)) · owner: builder + release engineer

- Provision the chosen vendor per the ADR-0012 checklist (EU region, HA Postgres, PITR, CDN path routing, WAF rules). Analytics per ADR-0008 §9 (`track()` port, `/ingest/*` with IP stripped, server jobs). Privacy notice and legal review. Content gate: 1,080 verified, schedule ≥ 30 days ahead.
- **Accept:** ADR-0012 §10 scenarios pass at 3× Stage 1 peak with the invariant script clean; PITR restore drill and failover drill inside §9 targets; ADR-0008 SLO alerts firing in a test; analytics events visible with no IP or free text; schedule horizon alert works.

### M9 — Native decision gate · owner: architect + product

A short decision record against ADR-0013 §6 (all six criteria). No code. Includes a 1-week Capacitor spike on real devices.

### M10 — Capacitor builds (only after M9 = go)

Bearer transport and CORS allowlist (ADR-0009 §2–§3), secure token storage, deep links, native push, haptics, store-compliance checklist (ADR-0013 §5). Registration (email magic link, Apple, Google) must be live first or shipped with it. Split into sub-milestones at the gate.

## Verify commands (to be added to `package.json` in M1)

```jsonc
"typecheck":   "tsc -b",                     // tsconfig.app/node set "noEmit": true (Vite template default)
"lint":        "eslint . --max-warnings=0",
"test:unit":   "vitest run",
"build":       "vite build",
"e2e":         "playwright test",            // webServer: vite preview --port 4317 --strictPort
"verify:fast": "npm run typecheck && npm run lint && npm run test:unit",
"verify":      "npm run verify:fast && npm run build && npm run e2e"
```

Use port **4317** for `vite preview`/e2e and **5317** for `vite dev`, to avoid clashing with other agents. Lighthouse is deliberately left out of `verify` for now. Add it as `verify:perf` once M2 is stable.

## Backend seam (M5)

Decided (PRD v1.1 §12.1): Node.js + TypeScript modular monolith with PostgreSQL, reusing `src/domain` (as `packages/domain`) on the server. Hosting pattern decided in v1.2 (container platform + managed Postgres, one EU region, CDN on one hostname; [ADR-0012](adr/0012-scale-and-capacity.md)); vendor open.

`QuestionRepository` and `ProgressRepository` return Promises; the local implementations wrap bundled data and localStorage. M5f adds API implementations and a `RoundGateway` seam, because the server, not the browser, now runs the reducer. The API serves questions **without answers** until a round is finished and scores submissions server-side, which removes the answer-leakage risk (critique #12). Zod schemas in `packages/contracts` are the API contract, exported to OpenAPI. Details: [ADR-0008](adr/0008-backend-architecture.md), [ADR-0009](adr/0009-guest-identity-and-sessions.md), [ADR-0010](adr/0010-server-authoritative-rounds.md), [ADR-0011](adr/0011-data-model.md).

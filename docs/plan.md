# Top 10 Trivia — Delivery Plan (front-end prototype)

## Scope

Browser trivia game. Round = 6 questions, one non-pausing timer whose length depends on difficulty (**Easy 120 s · Medium 90 s · Hard 60 s**; Daily total 270 s), one locked free-text answer per question. Skipped questions can be revisited while time remains ([ADR-0006](adr/0006-difficulty-timers-and-skip-return.md)). Answer at position N of the question's top 10 scores N points; anything else scores 0. Max 60 per round, 180 per Daily.
Modes: **Daily** (Easy/Medium/Hard rounds, identical for all players on a date, no replay, streak, share) and **Unlimited** (pick categories and difficulty, replay).
**In scope now:** React + TypeScript + Vite SPA, mock question data in the bundle, localStorage persistence.
**Out of scope:** backend, accounts, leaderboards, anti-cheat. The design keeps a seam for a later Postgres/API (see [ADR-0004](adr/0004-state-and-persistence.md)).

Related: [ADRs](adr/) · [Brief critique](brief-critique.md) · [AGENTS.md](../AGENTS.md)

## Quality drivers (measurable)

| Driver            | Target                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Timer fairness    | Timer derived from `endsAt` timestamp; drift < 250 ms vs wall clock, survives tab throttling and reload                |
| Input latency     | Submit → feedback chip visible < 100 ms (local matching, ≤ ~40 candidates)                                             |
| Matching accuracy | 0 known false positives in the content-lint suite; documented typo tolerance ([ADR-0002](adr/0002-answer-matching.md)) |
| Daily determinism | Same date key → same 18 question IDs for every build that contains that date in the schedule                           |
| Resilience        | Corrupt/old localStorage never crashes the app; bad keys reset individually                                            |
| Responsive        | Usable at 320 px width; dedicated desktop layout ≥ 1024 px (not a stretched phone)                                     |
| Accessibility     | WCAG 2.2 AA for everything except the essential round timing (see critique #13)                                        |
| Bundle            | Initial JS < 150 kB gzip (estimate/budget, measure in M1)                                                              |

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
    questions/    # <categoryId>.ts mock content (Zod-validated in tests)
    categories.ts # category registry (id, label, icon, order) — add a category = add entry + file
    daily-schedule.json  # generated, append-only (ADR-0003)
    repositories/ # interfaces + local implementations (QuestionRepository, ProgressRepository)
  storage/        # versioned localStorage adapter + migrations
  hooks/          # useCountdown(endsAt), useRound, useDaily, ...
  test/           # vitest setup, fixtures, builders
e2e/              # Playwright specs + fixtures
scripts/          # generate-daily-schedule.ts, content-lint.ts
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
- **Open (confirm before M3b):** Mixed = 90 s; `FINISH`/"End round" in timed rounds (it is required for relaxed).

Every new or changed test must pass 5 consecutive runs (`--repeat-each=5` for Playwright) before hand-off.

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

## Later (not now): backend seam

`QuestionRepository` and `ProgressRepository` return Promises. The local implementations wrap bundled data and localStorage. An `ApiQuestionRepository` can be added later. The API should then serve questions **without answers** and score submissions server-side, which removes the answer-leakage risk (critique #12). Zod schemas become the API contract (exported to OpenAPI).

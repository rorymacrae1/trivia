# AGENTS.md: Top 10 Trivia

Front-end-only prototype: React + TypeScript + Vite, mock data, localStorage. No backend.
Read first: [docs/plan.md](docs/plan.md), [docs/adr/](docs/adr/), [docs/brief-critique.md](docs/brief-critique.md).

## Layout (npm workspaces, ADR-0008 §1)
- `apps/web`: the SPA (`@t10/web`). Paths below starting `src/` are relative to it. Host root directory is `apps/web`.
- `apps/api` (`@t10/api`): Fastify + Zod API skeleton (ADR-0008). Imports `@t10/domain` and `@t10/contracts` only. Env in `apps/api/.env.example`.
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
| `npm run openapi:generate` / `openapi:check` | Write / drift-check `packages/contracts/openapi.json` |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | ESLint, zero warnings |
| `npm run test:unit` | Vitest (unit + component) |
| `npm run build` | Production build |
| `npm run e2e` | Playwright (mobile + desktop projects) against `vite preview` on **port 4317** |
| `npm run verify:fast` | typecheck + lint + unit. Run this in fix loops |
| `npm run verify` | verify:fast + build + e2e. **Run this before hand-off** |

New or changed tests must pass 5 runs in a row (`npx playwright test --repeat-each=5`, `npx vitest run` ×5).

## Architecture rules
- `packages/domain` is **pure TypeScript**: no React, DOM, `Date.now()`, `Math.random()` or storage. Inject `Clock` and seeded RNG.
- Layering: `screens → components / hooks / app`; `hooks → domain + data/repositories`; `domain → nothing`. Enforced by ESLint.
- Data access goes through `QuestionRepository` / `ProgressRepository` (async). Screens never touch `localStorage` directly.
- Timer: derive remaining time from `endsAt`. Never decrement a counter.
- Every localStorage key is namespaced `t10:v<N>:`, wrapped `{ v, data }`, Zod-validated, with a migration when the shape changes.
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
- Don't commit or push. Stop any server you start. Only use ports 5317 / 4317 (web) and 5318 / 4318 (api).
- Don't run destructive git or filesystem commands without confirmation.

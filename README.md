# Tengle

A browser trivia game built around ranking. Each question has a verified top ten. Players submit one answer per question, and the answer's rank in that top ten sets its points: 1st place scores 1, 10th scores 10, and anything outside the top ten scores 0. A less obvious answer is worth more, so players weigh a safe answer against a riskier one.

A round is six questions against one timer (3:00 at every level, Mixed included). Easy gives a second guess on every question and one help per round, Medium one second guess per round, and on Hard a miss sets the score back to 0 while skipping is safe (ADR-0020, ADR-0035). The Daily challenge is the same questions for everyone on a given Europe/London date, in three difficulties. Unlimited rounds pick categories and difficulty and can repeat.

The product definition is in [PRD.md](PRD.md). The delivery plan and its current status are in [docs/plan.md](docs/plan.md). Architecture decisions are in [docs/adr/](docs/adr/).

## Status

- **Web prototype (`apps/web`)**: done. It runs entirely in the browser on bundled mock questions with localStorage.
- **Backend (`apps/api`, `packages/contracts`)**: in progress. Content schema and import, guest sessions, and the round engine are committed. Daily, stats and the SPA's move to the API are not started. See [docs/plan.md](docs/plan.md#status-2026-12-18).
- **Content**: 126 seed questions, all drafts. Launch needs 1,080 human-verified questions.

## Repository layout

npm workspaces, Node 22 (see `.nvmrc`):

| Path                 | What it is                                                                           |
| -------------------- | ------------------------------------------------------------------------------------ |
| `apps/web`           | React + TypeScript + Vite single-page app (`@t10/web`)                               |
| `apps/api`           | Fastify + Zod + Drizzle/PostgreSQL API (`@t10/api`)                                  |
| `packages/domain`    | Pure TypeScript game rules: scoring, matching, round reducer, Daily selection, stats |
| `packages/content`   | Question seed, categories, Daily schedule and content lint                           |
| `packages/contracts` | API contract (Zod schemas and generated `openapi.json`)                              |
| `e2e/`               | Playwright end-to-end tests                                                          |
| `docs/`              | Plan, ADRs, brief critique, content notes, evidence                                  |

Package boundaries are enforced by ESLint and by `packages/content/test/import-boundaries.test.ts`.

## Getting started

```sh
nvm use            # Node 22
npm ci
npm run dev        # web on http://localhost:5317
```

To run the API you also need local Postgres (Docker):

```sh
npm run db:up
cp apps/api/.env.example apps/api/.env   # then set DATABASE_URL, as shown in the file
npm run db:migrate
npm run dev:api    # API on port 5318
```

## Checks

```sh
npm run verify:fast   # typecheck, lint, unit tests. Use in fix loops
npm run verify        # adds build and Playwright e2e. Run before handing off
npm run test:api:integration   # needs Docker
```

The full command list is in [AGENTS.md](AGENTS.md). Dev and e2e ports are 5317/4317 (web), 5318/4318 (API) and 5319 (Postgres).

## Working on this repo

[AGENTS.md](AGENTS.md) holds the architecture rules and conventions for contributors and coding agents. Read it before making changes.

# ADR-0004: State management and persistence

Status: Accepted (prototype) · Date: 2026-12-07 · **Superseded in part** by [ADR-0006](0006-difficulty-timers-and-skip-return.md): round state machine (slots + `current`, `GOTO`/`FINISH`), per-difficulty `endsAt`, v2 shapes of `active-round`/`history`/`daily`.

> **2026-12-08 (ADR-0007):** every `dateKey` in this ADR (`active-round`, `daily`, `getDaily`, streaks) is the **Europe/London** calendar date from `dailyKeyFromInstant(clock.now())`, never the device date. Keys stored before this change keep their old device-date values; no storage version bump.

## Context

State has three lifetimes:

- the **active round** (seconds; must survive reload for fairness)
- **daily progress** (per date; no replay)
- **long-term stats and settings** (months)

Persistence is localStorage now and a Postgres-backed API later. The storage format is a one-way door for existing players, so it must be versioned from day one.

## Decision

**Domain logic as pure reducers. React Context only for dependency injection and session state. Versioned, Zod-validated localStorage behind async repository interfaces.**

### Round state machine (`src/domain/round/`)

```
intro → playing(questionIndex) → finished
actions: START(now) | SUBMIT(text, now) | SKIP(now) | EXPIRE(now, draftText?) | RESUME(snapshot, now)
```

- Timer = `endsAt = startedAt + 60_000`. Remaining time is always `endsAt - now()`; there is no decrementing counter. This is robust to throttled background tabs, sleep and reload.
- `now` is injected (a `Clock` interface) so unit tests and Playwright `page.clock` both control time.
- Each `SUBMIT`/`SKIP`/`EXPIRE` appends an immutable `AnswerRecord { questionId, input, result, points, atMs }`. Score is **derived** from records, never stored separately.
- `EXPIRE` with non-empty draft text submits it as the answer to the current question (critique #6).

### Persistence (`src/storage/`)

| Key                   | Content                                                                                        | Notes                                      |
| --------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `t10:v1:settings`     | sound, reduced motion, hasSeenHowTo                                                            |                                            |
| `t10:v1:active-round` | `RoundSnapshot` (mode, dateKey?, difficulty, questionIds, startedAt, endsAt, records, draft)   | Written on every action; cleared on finish |
| `t10:v1:daily`        | `{ [dateKey]: { easy?: RoundResult; medium?: …; hard?: … } }` (`dateKey` = Europe/London date) | Prune entries older than 400 days          |
| `t10:v1:history`      | `RoundResult[]`                                                                                | Capped at last 500 rounds                  |
| `t10:v1:stats`        | Derived aggregates cache (rebuildable from history)                                            | Streak, best, per-category averages        |
| `t10:v1:seen`         | Unlimited question IDs already served                                                          | Avoids repeats until the pool is exhausted |

- Every value is wrapped as `{ v: number, data }`. On read: parse → migrate (`migrations[v]`) → Zod validate. On failure, back up the raw value to `t10:corrupt:<key>:<ts>`, reset **that key only**, and log a warning. The app never crashes on storage.
- Writes are wrapped in try/catch for `QuotaExceededError` and private mode. On failure the app falls back to in-memory storage and shows a non-blocking "progress won't be saved" banner.
- Multiple tabs: listen to the `storage` event. If another tab starts or finishes a Daily round, the current tab refreshes its daily view. Only one active round per browser (last writer wins, flagged in the UI).

### Reload / tab close

- **Daily:** a round is "consumed" at `START`. On reload, if `now < endsAt` it resumes with the true remaining time; otherwise it is finalised with the records so far. This prevents reloading to preview questions.
- **Unlimited:** if `now < endsAt` it resumes; otherwise it is discarded without counting toward stats.

### Repository seam

```ts
interface QuestionRepository {
  getDaily(dateKey): Promise<DailySet>
  getQuestions(ids): Promise<Question[]>
  pickUnlimited(filter, exclude): Promise<Question[]>
  listCategories(): Promise<Category[]>
}
interface ProgressRepository {
  loadActive()
  saveActive(s)
  recordResult(r)
  getDaily(dateKey)
  getHistory()
  getStats()
}
```

Both are provided via `AppProvidersContext`. The local implementations come first. Async signatures from day one, so swapping in an API is non-breaking.

## Options considered

| Option                              | Pros                                                      | Cons                                                                                  |
| ----------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Pure reducer + Context (chosen)** | No dependency, trivially testable, explicit state machine | Some boilerplate; Context re-render care needed (split contexts)                      |
| Zustand + persist middleware        | Less boilerplate, built-in persistence                    | Persistence becomes implicit and unversioned unless wrapped; logic drifts into stores |
| Redux Toolkit                       | Devtools, conventions                                     | Heavy for one state machine                                                           |
| XState                              | Formal statecharts                                        | Learning curve and dependency for ~4 states                                           |
| IndexedDB                           | Bigger quota, async                                       | Overkill for < 1 MB of data                                                           |

## Consequences

- Stats are derived from history, so stats definitions can change later without a migration.
- The localStorage schema is the migration source for a future "sync my progress" import into the API.

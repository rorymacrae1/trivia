# ADR-0010: Server-authoritative rounds

Status: Proposed · Date: 2026-12-08 · Implements: [PRD](../../PRD.md) v1.1 §3.4, §3.5, §5, §11.2, §12.4, §12.5 · Builds on: [ADR-0006](0006-difficulty-timers-and-skip-return.md) (reducer), [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) (daily key), [ADR-0002](0002-answer-matching.md) (matching), [ADR-0005](0005-answer-feedback.md) (feedback chip) · Related: [ADR-0011](0011-data-model.md) · Amended by: [ADR-0012](0012-scale-and-capacity.md)

> **Amendment 2026-12-08 (PRD v1.2).** Grace of 2 s confirmed by the user (still config, §3). For scale (ADR-0012): the Daily attempt is claimed in `daily_attempt` (§2); the round row lock is taken **before** the idempotency lookup because `round_action` is time-partitioned (§3); finalisation enqueues jobs (§5); content and reveal payloads can be served by capability URL from Stage 2 (§8).

> **Amendment 2026-12-18 (rest after an answer, §3a).** The per-answer reveal and Continue dialog stop the clock, as the prototype does, but the server owns the pause and caps it at `REST_MAX_MS = 15 s` per answer. Decided by the user over "clock keeps running, short reveal" (no server change) and "uncapped pause" (lets a player look up skipped questions with the clock stopped).

> **Amendment 2026-12-30 (loading is free).** A timed round is created with its clock stopped, for at most `START_WAIT_MAX_MS = 30 s`, until the questions are on screen: [ADR-0052](0052-the-clock-waits-for-the-questions.md).

## Context

In the prototype the browser owns the clock, the answers and the score. PRD §12.4 moves round start and expiry, answer validation, scoring, daily attempts and streaks to the backend. The round reducer (`packages/domain`, today `src/domain/round/reducer.ts`) is pure and takes `now` as input, so the server can run it unchanged against a persisted state.

## Decision drivers

| Driver | Implication |
|---|---|
| Deadline is the server's (PRD §3.5) | `endsAt` computed and stored at start; client clocks never decide anything |
| In-flight fairness (PRD §3.4 last bullet) | A submit sent before the deadline is accepted even if it arrives late, within a bound |
| Exactly-once effects (PRD §11.2, §12.5) | Retries never double-score, double-start or double-count a streak |
| No answer leakage | Answers, aliases and ranks reach the client only after the round is finished |
| Responsiveness | Next question appears immediately; feedback chip within 500 ms |

## Options considered

### Accepting in-flight submissions

| Option | Abuse surface | Complexity |
|---|---|---|
| Trust a client `sentAt` within a tolerance | Client can forge `sentAt` | Low |
| **Server receive time + fixed grace, at most one answer accepted in grace (chosen)** | ≤ one extra answer, ≤ grace seconds | Low |
| Signed per-question tokens with timestamps | Low | High; no added fairness over the above |

### Action API shape

| Option | Notes |
|---|---|
| One endpoint per command (`/answers`, `/skip`, `/goto`, `/finish`) | More routes, same logic |
| **One `POST /rounds/:id/actions` with a discriminated union mirroring `RoundAction` (chosen)** | 1:1 with the reducer; one idempotency path |

## Decision

### 1. Endpoints

| Method and path | Purpose |
|---|---|
| `GET /api/v1/daily/today` | `{ dateKey, nextResetAt, serverNow, difficulties: { easy: { status: 'not-played' \| 'playing' \| 'finished', roundId?, score? }, ... } }`. No questions |
| `POST /api/v1/rounds` | Start a round (below) |
| `GET /api/v1/rounds/:id` | Current `RoundView` (finalises it first if overdue) |
| `POST /api/v1/rounds/:id/actions` | `SUBMIT`, `SKIP`, `GOTO`, `FINISH`, `EXPIRE` |
| `GET /api/v1/rounds/:id/results` | Full reveal; `409 round_not_finished` before the end |
| `GET /api/v1/me/history?cursor=` | Finished rounds, newest first |
| `GET /api/v1/me/stats` | Aggregates from `packages/domain/stats` over server rounds |
| `GET /api/v1/categories` | Category registry with counts |

All mutating calls require an `Idempotency-Key` header (UUID).

### 2. Round start

`POST /api/v1/rounds` body: `{ mode: 'daily', difficulty }` or `{ mode: 'unlimited', difficulty: Difficulty | 'mixed', categories: string[], relaxed: boolean }`.

In one transaction:

1. `now = clock.now()` (server). For Daily, `dateKey = dailyKeyFromInstant(now)`; the client never sends a date. The challenge for `(dateKey, difficulty)` must be published, else `409 daily_not_published`.
2. Daily: insert the `round` row and claim `daily_attempt (player_id, daily_date, difficulty, round_id)` in the same transaction; its primary key (and, until play tables are partitioned, the partial unique index on `round`, ADR-0011) makes a second attempt impossible. On conflict, return the existing round: `200` with its `RoundView` if still playing (resume), or `409 daily_already_played` with its results link if finished.
3. Unlimited: pick 6 questions with `selectUnlimited` (domain), excluding questions served to this player in their last 50 rounds (**estimate**), topping up when the pool is small (as `pickUnlimited` does today).
4. `durationMs = relaxed ? null : durationFor(difficulty)`, `endsAt = now + durationMs`. Both stored; never recomputed from the table later.
5. Insert 6 `round_question` rows pinning `(question_id, content_version)` (Daily copies them from `daily_challenge_question`), and 6 `round_answer` rows with `status = 'unanswered'`.
6. Store the idempotency key on the round; a retry with the same key returns the same round.

Response `201 RoundView`:

```ts
interface RoundView {
  roundId: string
  mode: 'daily' | 'unlimited'
  dateKey: string | null
  difficulty: Difficulty | 'mixed'
  timing: 'timed' | 'relaxed'
  durationMs: number | null
  startedAt: string // ISO UTC
  endsAt: string | null
  serverNow: string
  status: 'playing' | 'finished'
  endReason: 'completed' | 'expired' | 'ended' | null
  current: number
  questions: { position: number; questionId: string; prompt: string; rankHint: string; categoryId: string }[]
  slots: {
    position: number
    status: 'unanswered' | 'skipped' | 'answered'
    skips: number
    feedback: Feedback | null // only for answered slots
  }[]
  score: number // sum of answered points so far
}
type Feedback =
  | { kind: 'ranked'; rank: number; matched: string; points: number }
  | { kind: 'extra'; rank: number; points: 0 }
  | { kind: 'none' | 'ambiguous'; points: 0 }
```

The round **intro screen stays client-only** and shows difficulty and duration without calling start, so viewing the intro never consumes a Daily or reveals questions.

### 3. Actions

Body: `{ type: 'SUBMIT', position, text } | { type: 'SKIP', position } | { type: 'GOTO', position, target } | { type: 'FINISH' } | { type: 'EXPIRE', position, draft? }`. `position` is the client's view of `current`.

Server algorithm, in one transaction:

1. `SELECT ... FOR UPDATE` the round (serialises actions per round; contention is one player). Ownership check: not the session's player → `404`.
2. Look up `(round_id, idempotency_key)` in `round_action` (partitions with `received_at ≥ round.started_at`). Found with the same request hash → return the stored response. Found with a different hash → `422 idempotency_key_reused`. The lock in step 1 makes this check-then-insert safe without a cross-partition unique index (ADR-0012 §5).
3. Rebuild `RoundState` from `round` + `round_answer` + pinned question versions (immutable, cached in process).
4. If `position !== state.current` → `409 stale_position` with the fresh `RoundView` (two tabs, or a lost response). The client adopts it.
5. Let `t = clock.now()` (receive time) and `deadline = endsAt`:
   - `t ≤ deadline`: apply the action with `now = t`.
   - `deadline < t ≤ deadline + SUBMIT_GRACE_MS` and type `SUBMIT` or `EXPIRE` with non-empty text: apply `EXPIRE(now = deadline, draft = text)`. The answer is scored for the current question and the round finalises as `expired`. At most **one** answer can be accepted in grace, because the round is finished afterwards.
   - otherwise past the deadline: apply `EXPIRE(now = deadline)` with no draft. Return `200` with the final `RoundView` for an `EXPIRE` action, `409 round_expired` (same body) for anything else.
   - An `EXPIRE` that arrives before the deadline (client clock ahead) is a reducer no-op; the client re-reads `GET /rounds/:id` after the deadline.
   - Relaxed rounds (`endsAt = null`) skip this step.
6. Persist the changed slots, `current`, `status`, `end_reason`, `finished_at`, `score`, `last_action_at`, and the `round_action` row with its response.
7. If the round finished: run **finalisation** (§5) in the same transaction.

**`SUBMIT_GRACE_MS = 2000`, confirmed by the user (2026-12-08); the value remains an estimate**: it should cover p99 client→server latency on mobile networks plus retry. Validate with beta telemetry (count of grace-accepted submits and their lateness) and tune; it is config, a two-way door.

- Matching (`matchAnswer`) runs only on the server, against the pinned `content_version`. Input is trimmed and limited to 200 characters (`422` above that).
- `atMs` for a record is `min(t, deadline) − startedAt`, as the reducer already clamps.
- `SKIP`, `GOTO` and `FINISH` follow the ADR-0006 guards exactly; a guarded no-op returns `200` with the unchanged view (reference-equal state → no writes).
- The response is the new `RoundView`. For `SUBMIT`, the answered slot's `feedback` drives the ADR-0005 chip.

### 3a. Rest after an answer (amendment 2026-12-18)

The reveal after each answer is a rest: the clock stops until the player continues, for at most `REST_MAX_MS = 15_000` (**estimate**; a domain constant, so client and server can't disagree).

- A `SUBMIT` that is scored on a timed round that is still playing starts a rest: `paused_at = t`. `SKIP`, `GOTO`, relaxed rounds and a `SUBMIT` that finishes the round never pause.
- `CONTINUE { position }` (new action) ends it. **Every** action with a time ends a running rest first, so a lost `CONTINUE` costs nothing: `rest = clamp(t − paused_at, 0, REST_MAX_MS)`, `ends_at += rest`, `paused_ms += rest`, `paused_at = NULL`. A rest past the cap is credited with exactly the cap.
- While paused the deadline is `ends_at + min(t − paused_at, REST_MAX_MS)`, so the clock shows `ends_at − paused_at` frozen, then runs again once the cap is reached. Overdue (sweeper, lazy expiry, grace) uses this deadline: a paused round is overdue only after `ends_at + REST_MAX_MS + grace`.
- Columns: `round.paused_at`, `round.paused_ms` (`0 … 6 × REST_MAX_MS`). The invariant becomes `ends_at = started_at + duration_ms + paused_ms`. `t10_app` may update `ends_at`, `paused_at`, `paused_ms`; the CHECKs bound what it can write.
- Answer times (`at_ms`) and `timeUsedMs` are play time, excluding rests. `RoundResult` gains optional `pausedMs` (absent = 0, so stored prototype results still parse).
- The client shows the reveal while the `SUBMIT` is in flight ("Checking the rankings…"), auto-continues at the cap, and sends `CONTINUE` when the player taps Continue. Cost: one small action per answer; no change to storage growth or contention (ADR-0012).

The same mechanism holds the clock before the first question, with its own cap ([ADR-0052](0052-the-clock-waits-for-the-questions.md)).

### 4. Expiry and abandoned rounds

- **Lazy:** every read or action on a `playing` round past `endsAt + SUBMIT_GRACE_MS` finalises it first.
- **Sweeper:** an in-process job every 60 s claims overdue rounds with `FOR UPDATE SKIP LOCKED` (batches of 100) so several instances never double-process, and finalises each in its own transaction:
  - Daily timed → `status = 'finished'`, `end_reason = 'expired'` (the attempt is consumed and counts; the reveal is available on return, PRD §3.5).
  - Unlimited timed → `status = 'abandoned'`, `end_reason = 'expired'`. Kept for analytics (abandonment rate, PRD §13.2), excluded from history and stats, matching today's "discarded" behaviour.
  - Relaxed with no action for 24 h (**estimate**) → `abandoned`, `end_reason = 'ended'`.
- A client that is still on the page at the deadline sends `EXPIRE` with its draft, so its round finishes as `expired` (not abandoned) and the draft is scored.
- Drafts are not sent to the server while typing. If the browser is closed, the draft is lost. Accepted: the alternative (streaming drafts) adds write load for a rare case.
- An expired Daily can never be restarted: the unique index holds, and start returns `409 daily_already_played`.

### 5. Finalisation (same transaction as the finishing action)

1. `round.score = Σ points`, `leaderboard_eligible = (timing = 'timed' and source = 'live')`.
2. Daily only (`status = 'finished'`, any `end_reason`): upsert `daily_progress(player_id, daily_date)` setting that difficulty's score and round id. Columns stay `NULL` for unplayed difficulties ("Not played", never 0).
3. Daily only: recompute the streak (§6).
4. Idempotent by construction: finalisation runs only on the `playing → finished` transition, which the row lock serialises.
5. Insert `job` rows (ADR-0012 §6) for `round_finished` analytics (ADR-0008 §9) and, when those features exist, leaderboard aggregation and achievements. Jobs carry a `dedupe_key` of `round_id:kind`, so a retried finalisation can't enqueue twice.

### 6. Streaks by London date

> Amended by [ADR-0044](0044-streaks-cover-one-missed-day.md): one missed day no longer ends a run, and the display rule allows for it.

- Rule (PRD §5.2, ADR-0007): a London date counts if the player **finished** at least one live Daily round bound to it (`completed`, `expired` or `ended`). Unlimited, Relaxed and imported rounds never count.
- Rounds stay bound to their start date, so a round started at 23:59 London can finish after a later date's round. To stay order-independent, finalisation **recomputes** the current run from `daily_progress` (walk back from the latest played date with a gaps-and-islands query; bounded by run length) and stores `current_length`, `current_end_date`, `longest_length`.
- Display: `currentStreak = current_end_date ≥ yesterday(today) ? current_length : 0`, where `today = dailyKeyFromInstant(serverNow)`. Same rule as `computeDailyStats` today.
- Dates are `date` values produced by `dailyKeyFromInstant`; never from Postgres `current_date` (session time zone).

### 7. What the client may still compute

| Client may | Client must not |
|---|---|
| Timer display: `remaining = endsAt − (Date.now() + offset)`, `offset` from `serverNow` and request round-trip midpoint | Decide expiry, score, or which questions to serve |
| Optimistically advance to the next pending question with `nextPending` (it knows all statuses), then reconcile with the server's `current` | Hold answers, aliases or ranks before results |
| Show a "Checking…" chip until the server's `feedback` arrives | Compute the Daily key for anything but display |
| Queue actions in order, one in flight per round, retry with the same `Idempotency-Key` and backoff | Retry with a new key |
| Send `EXPIRE` with the draft when its displayed timer hits zero | — |

Every request attempt has a time limit (10 s; round actions 6 s, two attempts), covering the response and its body. A mobile connection can drop without an error, which would otherwise leave "Checking…" up indefinitely; past the limit the attempt is aborted and counts as a network failure, so the action stalls, "Reconnecting…" shows, and the queue re-sends it with the same key (added 2026-12-21 after a tester's report of rounds freezing).

### 8. No answers before the round ends

- Pre-finish responses contain only prompt, rank hint, category and the player's own feedback. Response schemas in `packages/contracts` have no answer fields, and Fastify serialises against them, so extra fields are stripped.
- `GET /rounds/:id/results` returns the ADR-0005 reveal (ranked list with values, extras, methodology, effective date, sources, explanation) only when `status = 'finished'`.
- From ADR-0012 Stage 2, `RoundView` adds an optional `contentUrl` and results add `revealUrl`: unguessable capability URLs to immutable, CDN-cached payloads that are only ever returned after start (prompts) or after finish (reveal). Additive within `/api/v1`; inline fields remain.
- The web bundle in API mode does not include `questions.seed.json` (lint boundary + a build check that greps the output for a sample of canonical answers).
- Fitness test: an integration test plays rounds through every action path and asserts no pre-finish response contains any canonical or alias string other than the player's own matched entry.
- The feedback chip reveals the rank of the player's own answer only (ADR-0005). Probing across many guests to learn a Daily's answers remains possible; it matters only for leaderboards (ADR-0009 §4).

### Sequence: submit near the deadline

```mermaid
sequenceDiagram
  participant C as Browser
  participant A as API
  participant D as Postgres
  C->>A: POST /rounds/:id/actions SUBMIT(pos=4,"Brazil") Idempotency-Key k1
  A->>D: BEGIN, SELECT round FOR UPDATE, check round_action(k1)
  Note over A: t = deadline + 800 ms (within 2 s grace)
  A->>A: reducer EXPIRE(now=deadline, draft="Brazil") with matchAnswer
  A->>D: UPDATE round_answer and round (finished, expired), upsert daily_progress, recompute player_streak, INSERT round_action(k1)
  A->>D: COMMIT
  A-->>C: 200 RoundView(status=finished, slot 4 feedback rank 7, +7 points)
  C->>A: retry same k1 (lost response)
  A-->>C: 200 stored response (no double scoring)
```

## Consequences

- Answer feedback now needs a round trip. The next question still appears instantly (prompts arrive at start); only the chip waits.
- Offline play is no longer possible for live rounds. A lost connection past the grace window loses the pending answer; the round finalises without it.
- Rule changes in `packages/domain` apply to client and server in one commit; contract tests catch shape drift.
- **One-way doors:** `RoundView` and action contract once shipped, finalisation semantics (what counts for streaks), Daily attempt uniqueness.
- **Two-way doors:** grace value, sweeper interval, Unlimited no-repeat window, abandoned-round thresholds.

## Implementation notes (2026-12-18, M5d review)

- **§3 order.** The code checks "past deadline + grace" before "stale position", so a request that arrives after grace gets `round_expired` with the finalised view, not `stale_position`. Both are 409 and carry the view to adopt. The code order is the one to keep.
- **§4 sweeper.** `sweep()` in the rounds service runs every `ROUND_SWEEP_INTERVAL_MS` (default 60 000; 0 disables) from `buildApp`, one pass at a time per instance. Each round is locked with `FOR UPDATE SKIP LOCKED` and its state re-checked under the lock, so instances never finalise the same round twice. The Relaxed idle cutoff is inclusive: a last action exactly 24 h ago counts as idle.
- **§8 reveal.** `GET /api/v1/rounds/{id}/results` returns `RoundResults`: prompt, ranking, every ranked and extra answer with its value, sources, explanation, and the player's own answers. Aliases are not revealed. 409 `round_not_finished` while playing; 404 for other players and for abandoned rounds.
- **Replays first.** A retry of a start key is answered from the stored round before the start rate limit is charged.

## Tests required (in addition to the ADR-0006 domain suite)

1. Start Daily twice in parallel → one round, the other call returns it.
2. Start after finishing → `409 daily_already_played`; after expiry by the sweeper → same.
3. `SUBMIT` at `deadline − 1 ms`, `+1 ms`, `+grace`, `+grace + 1 ms` → scored, scored and finalised, scored and finalised, rejected with `round_expired`.
4. Two late `SUBMIT`s within grace → only the first scores.
5. Same `Idempotency-Key` replayed → identical response, one `round_action` row; same key with a different body → `422`. Includes a replay that lands in the next weekly `round_action` partition.
6. `stale_position` returns the fresh view; two tabs converge.
7. Sweeper: Daily → finished/expired with progress and streak updated; Unlimited → abandoned, absent from history; two sweeper instances never double-finalise.
8. Streak: rounds finishing out of date order, DST transition dates, gap of one day, imported rounds ignored.
9. Leakage fitness test (§8) across all actions.

# ADR-0006: Difficulty-based timers and returning to skipped questions

Status: Accepted (prototype) · Date: 2026-12-08 · Supersedes in part: [ADR-0004](0004-state-and-persistence.md) (round state machine, `active-round`/`history`/`daily` shapes), [ADR-0005](0005-answer-feedback.md) (chip rules), [critique](../brief-critique.md) #2, #6, #7, #13, #16, #19 · Amended by: [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) (streak date key)

> **2026-12-08 (PRD v1.1):** The open items are confirmed. Mixed = 90 s. `FINISH` / **End round** ships in timed and relaxed rounds. Relaxed mode is Unlimited only and excluded from leaderboards and achievements; it never affects streaks. Streak and Daily keys use the Europe/London date (ADR-0007), not the local date.

## Context

Product decision (2026-12-08):

1. **Round duration depends on difficulty**: Easy 120 s, Medium 90 s, Hard 60 s, for Daily and Unlimited. Relaxed mode stays untimed. Daily total = 270 s.
2. **Skipped questions can be revisited**:
   - (a) _automatically_: once no unanswered question remains, the game cycles to the next skipped question while time remains. The round ends when no skipped or unanswered questions remain;
   - (b) _manually_: the player can jump back to a **skipped** question (for example through the progress dots).
3. **Answered questions are locked**: one answer each, with no edits.
4. Timer expiry still auto-submits the draft of the **current** question.

The current reducer (`src/domain/round/reducer.ts`) assumes linear progress: the current index is `records.length` and `records[i]` belongs to question `i`. Skip is terminal. That invariant is gone, so the state model, snapshot and stored results all change. The storage format is a one-way door, so the change needs a versioned migration.

## Decision drivers

| Driver                             | Implication                                                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Fairness (Daily identical for all) | Duration is a pure function of difficulty and is stored with the round, so a later rule change never rewrites past rounds          |
| Reload resilience (ADR-0004)       | The snapshot must capture everything needed to resume: statuses, current pointer and draft                                         |
| Testability                        | Next-question selection is a pure, table-testable function                                                                         |
| Back-compat                        | v1 data (history, daily, an in-flight active round) must load without loss. A Daily round in flight must never be dropped          |
| Minimal blast radius               | Keep `RoundResult.records` as **one record per question in question order**, so share tiles, results reveal and stats keep working |

## Options considered

| Option                                                                          | Pros                                                                                           | Cons                                                                                                         |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| A. Append-only event log (`ANSWER`/`SKIP`/`VISIT` events) with derived statuses | Full audit trail; fits ADR-0004's "immutable records"                                          | Every reader must fold the log; harder invariants; larger snapshots; results shape changes for all consumers |
| **B. Per-question slot array + `current` pointer (chosen)**                     | Direct invariants, O(1) status lookups, small snapshot; finalised `records` keep today's shape | Loses fine-grained visit history (only a `skips` count per question is kept)                                 |
| C. Keep `records` linear and add a separate "skipped queue"                     | Smallest diff                                                                                  | Two sources of truth; `records[i] ↔ question i` breaks as soon as you revisit                                |

Duration rule: **(chosen)** a constant table in `domain/round` keyed by difficulty, resolved at `START` and persisted as `durationMs`. The alternative, a per-question time budget summed per round, has no driver now; it would only matter for Mixed.

## Decision

### Durations

```ts
// src/domain/round/types.ts
export const ROUND_DURATION_MS = {
  easy: 120_000,
  medium: 90_000,
  hard: 60_000,
  mixed: 90_000,
} as const
export const DAILY_TOTAL_MS = 270_000 // = easy + medium + hard; asserted in a test
export const durationFor = (d: Difficulty | 'mixed') => ROUND_DURATION_MS[d]
```

- `RoundConfig.durationMs` is resolved by `startRound` (`config.durationMs ?? durationFor(difficulty)`) and **persisted** in the snapshot and result. Relaxed rounds store `durationMs: null`.
- **Assumption:** Mixed (Unlimited only) uses 90 s. **Confirmed (PRD v1.1).**

### State model

```ts
type QuestionStatus = 'unanswered' | 'skipped' | 'answered'
interface QuestionSlot {
  status: QuestionStatus
  skips: number // times the player left this question unanswered
  lastSkipAtMs: number | null
  record: AnswerRecord | null // non-null ⇔ status === 'answered'
}
interface RoundState {
  phase: 'intro' | 'playing' | 'finished'
  config: RoundConfig // durationMs resolved
  startedAt: number | null
  endsAt: number | null
  finishedAt: number | null
  endReason: 'completed' | 'expired' | 'ended' | null
  slots: readonly QuestionSlot[] // index = question position
  current: number // index into slots
  draft: string // belongs to `current` only
}
```

Invariants (asserted by tests, and validated on resume):

1. `slots.length === config.questions.length`.
2. `answered` is terminal. `record` is set exactly when the status is answered.
3. While `playing`, `slots[current].status !== 'answered'`.
4. `unanswered` slots form a **contiguous suffix**. The first one is the _frontier_. This holds because leaving a question without answering always marks it `skipped`.
5. Score = sum of `record.points` over answered slots (still derived, never stored separately).

### Actions

| Action                      | Guard                                                               | Effect                                                                                                                                                                                             |
| --------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `START(now)`                | `intro`                                                             | `endsAt = now + durationMs` (or null if relaxed), `current = 0`                                                                                                                                    |
| `SET_DRAFT(text)`           | `playing`                                                           | Sets the draft                                                                                                                                                                                     |
| `SUBMIT(text, now)`         | `playing`, text non-empty                                           | Past deadline → `EXPIRE` with text. Otherwise match against `current`, mark it `answered`, clear the draft, then `next()`                                                                          |
| `SKIP(now)`                 | `playing`, **another pending question exists**                      | Past deadline → expire with draft. Otherwise mark `current` skipped (`skips++`), clear the draft, then `next()`. If `current` is the only pending question it is a **no-op**; the UI disables Skip |
| `GOTO(index, now)`          | `playing`, `slots[index].status === 'skipped'`, `index !== current` | Past deadline → expire with draft. Otherwise mark `current` skipped (implicit skip, draft discarded) and set `current = index`                                                                     |
| `EXPIRE(now, draft?)`       | `playing`, `now ≥ endsAt`                                           | Submit a non-empty draft for `current` (also on a revisit). Then finalise: `finishedAt = endsAt`, `endReason = 'expired'`                                                                          |
| `FINISH(now)` **(confirmed)** | `playing`, no `unanswered` slot left                                | Finalise with `endReason = 'ended'`. Needed so **relaxed** rounds can end with skips outstanding; also offered in timed rounds ("End round", behind a confirm dialog)                              |

Answered slots are never targets of `SUBMIT` or `GOTO`. Calling either on an answered slot returns the same state (reference-equal).

### Next-pending selection (`nextPending(slots, from)`, pure)

1. If an `unanswered` slot exists, go to the **frontier** (the lowest-index unanswered slot). This keeps forward play linear even after a manual jump back.
2. Otherwise, go to the next `skipped` slot **cyclically after `from`**, excluding `from` itself (round-robin, so the player doesn't bounce between the same two questions).
3. Otherwise, there are no pending questions: finalise with `endReason = 'completed'`.

Examples (S = skipped, A = answered, U = unanswered, * = current):

| Before       | Action  | After                                             |
| ------------ | ------- | ------------------------------------------------- |
| A S *U U U U | SUBMIT  | A S A *U U U                                      |
| A S A A A *U | SKIP    | A *S A A A S                                      |
| A *S A A A S | SKIP    | A S A A A *S                                      |
| A S A *U U U | GOTO(1) | A *S A S U U (the left question becomes skipped)  |
| A *S A S U U | SUBMIT  | A A A S *U U (frontier first, not the skipped Q4) |
| A A A A A *S | SKIP    | no-op (only pending question)                     |
| A A A A A *S | SUBMIT  | completed                                         |

### Finalised records

When the round finishes, `records = slots.map(toFinalRecord)` in **question order**:

| Slot at finish | Final record                                                                         |
| -------------- | ------------------------------------------------------------------------------------ |
| answered       | the stored record                                                                    |
| skipped        | `{ kind: 'skipped' }`, 0 pts, `atMs = lastSkipAtMs`                                  |
| unanswered     | `{ kind: 'unanswered' }`, 0 pts, `atMs = durationMs` (or the finish time if relaxed) |

Each record gains `skips: number`, so results and stats can show "answered on the second visit".

### Persistence and migration

Keep the `t10:v1:` namespace and bump the **per-key envelope version** (`{ v, data }`) only for the keys whose shape changes. Renaming the namespace would force a copy-forward of every key for no gain.

| Key                | v   | Change                                                                              | v1 → v2 migration                                                                                                                                                                                                                                                                                                                               |
| ------------------ | --- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `active-round`     | 2   | `records` → `slots`, plus `current` and `durationMs`; `endReason` enum adds `ended` | `durationMs = endsAt === null ? null : endsAt − startedAt` (legacy rounds keep their 60 s). For `i < records.length`: a skipped record → `{status:'skipped', skips:1}`, else `{status:'answered', record}`. The rest → unanswered. `current` = frontier, else the first skipped. If nothing is pending, `resumeRound` finalises it as completed |
| `history`          | 2   | Each result adds `durationMs: number \| null`; each record adds `skips`             | `durationMs = timing==='timed' ? 60_000 : null`; `skips = kind==='skipped' ? 1 : 0`                                                                                                                                                                                                                                                             |
| `daily`            | 2   | Same `RoundResult` change                                                           | Same as history                                                                                                                                                                                                                                                                                                                                 |
| `settings`, `seen` | 1   | —                                                                                   | —                                                                                                                                                                                                                                                                                                                                               |

- `storage/index.ts` changes from a single `CURRENT_VERSION` to a per-key version (`readKey(name, schema, fallback, { version, migrations })` and `writeKey(name, data, version)`). Unknown or newer versions keep today's behaviour: back up and reset that key only.
- Migrations are pure functions in `src/storage/migrations.ts`, unit-tested with frozen v1 fixtures.

### Resume after reload

- The snapshot stores `slots`, `current`, `draft`, `durationMs`, `startedAt` and `endsAt`. `resumeRound` checks invariants 1–4 and returns `invalid` on any violation.
- Before the deadline: resume at `current` with the saved draft and the true remaining time.
- Past the deadline: Daily is finalised through `EXPIRE` with the **saved draft applied to `current`**. Unlimited is discarded. This replaces the `records.length < questions.length` special case in `hooks/game.ts#restore`.
- A v1 snapshot in flight is migrated (see above), never dropped. A Daily round stays consumed.

### Daily, streak, share

- **Daily:** each player gets the same questions and the same durations. Total 270 s, max 180 pts. "Consumed at START" and play-order gating are unchanged.
- **Streak:** unchanged rule. One completed Daily round on a Daily key (Europe/London date, ADR-0007) counts; `ended` counts as completed for the streak.
- **Share:** tiles stay in **question order** (hit/miss per question). Revisit order and skip counts are not shared. The per-round max stays `/ 60`, the total stays `/ 180`. No answer text (critique #12).

### Stats

- Score aggregates are unchanged (max 60 per round). They are already split by difficulty, and difficulty now also implies the time budget. **Do not compare time across difficulties.**
- Add `DifficultyStats.averageTimeUsedMs` and `averageTimeLeftMs`, from timed results only. `timeUsed = min(finishedAt, startedAt + durationMs) − startedAt`. Relaxed rounds are excluded.
- Tie-break for best and personal-best (critique #2): higher score → more time left → fewer total `skips`.
- Category stats: count skipped-at-finish as an attempted question with 0 points; `unanswered` stays excluded (unchanged).

### Copy (constraints for the designer)

| Where                          | Now                                                               | Becomes (intent; the designer owns the wording)                                                                                                                           |
| ------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home headline + document title | "Six questions. Sixty seconds."                                   | Must not state a single duration, e.g. "Six questions. One clock."                                                                                                        |
| HowToPlay rule + max           | "60 seconds covers all six questions" / "Max score: 60 per round" | "Easy 2:00 · Medium 1:30 · Hard 1:00. The clock doesn't pause." Add "Skip and come back while time remains. Answers are final." Max stays 60 per round, Daily 180 in 4:30 |
| RoundIntro figure              | `60` / "One 60-second clock"                                      | `durationMs` for this round (e.g. `1:30`)                                                                                                                                 |
| Gameplay helper                | "One guess per question…"                                         | Unchanged, plus a Skip hint: "Skipped questions come back"                                                                                                                |
| Gameplay expired banner        | "N questions unanswered"                                          | Count skipped and unanswered: "N questions left"                                                                                                                          |
| DailySummary                   | `/ 60`, `/ 180`                                                   | Unchanged. Optionally show "4:30 total"                                                                                                                                   |

## Consequences

- **Accessibility:** progress dots become interactive only for skipped questions. They can't stay inside `role="progressbar"`, so they move to a `<nav aria-label="Questions">` list. Skipped items are `<button>`s with labels such as "Question 2, skipped, go back"; the others are static items with status text. Target size ≥ 24×24 CSS px (WCAG 2.5.8). Visible focus is required. The rail `qlist` must not be `aria-hidden` if it becomes interactive. Revisits are announced through the existing polite live region ("Back to question 2, skipped earlier").
- **The longer Easy clock** (120 s) is announced at 30, 10 and 5 s, as today. No 60 s milestone is added.
- **Relaxed mode** becomes loopable. `FINISH` is the only way out with skips outstanding, so it must ship with this change. **(confirmed)**
- **Two-way doors:** the duration table, Mixed = 90 s, discarding the draft on skip or GOTO (per-question drafts could be added later without a schema change, because drafts are only ever current).
- **One-way doors:** the v2 storage shapes and `endReason: 'ended'`.

## Code areas to change

| File                                                                                                                                    | Function / symbol                                                                                                                                      | Change                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain/round/types.ts`                                                                                                             | `ROUND_DURATION_MS`, `RoundState`, `RoundAction`, `RoundSnapshot`, `RoundResult`, `AnswerRecord`                                                       | Duration table + `durationFor`, `DAILY_TOTAL_MS`, `QuestionSlot`/`QuestionStatus`, `current`, `GOTO`/`FINISH`, `durationMs`, `skips`, `endReason: 'ended'` |
| `src/domain/round/reducer.ts`                                                                                                           | `createRound`, `durationOf`, `currentQuestion`, `expire`, `advance`→`next`, `roundReducer`, `toSnapshot`, `toRoundResult`, `resumeRound`, `roundScore` | Slot model; new `nextPending`, `pendingCount`, `canSkip`, `canGoto`, `toFinalRecords` exports                                                              |
| `src/domain/index.ts`                                                                                                                   | exports                                                                                                                                                | Export the new helpers and types                                                                                                                           |
| `src/domain/stats/stats.ts`                                                                                                             | `computeStats`, `DifficultyStats`                                                                                                                      | Time used/left; skipped-at-finish counted                                                                                                                  |
| `src/storage/index.ts`                                                                                                                  | `CURRENT_VERSION`, `readKey`, `writeKey`                                                                                                               | Per-key version                                                                                                                                            |
| `src/storage/schemas.ts`                                                                                                                | `record`, `base`, `snapshotSchema`, `resultSchema`                                                                                                     | v2 shapes (`slots`, `current`, `durationMs`, `skips`, `ended`)                                                                                             |
| `src/storage/migrations.ts` (new)                                                                                                       | `activeRoundV1toV2`, `resultV1toV2`                                                                                                                    | Pure migrations                                                                                                                                            |
| `src/data/repositories/local.ts`                                                                                                        | `loadActive`, `saveActive`, `recordResult`, `getDaily`, `getAllDaily`, `getHistory`                                                                    | Pass the versions and migrations                                                                                                                           |
| `src/hooks/game.ts`                                                                                                                     | `restore`, `startRound`                                                                                                                                | Draft-on-expiry via `current`; resolve `durationMs`                                                                                                        |
| `src/screens/Gameplay/Gameplay.tsx`                                                                                                     | `Round`, `statuses`, `skip`, `lockIn`, `draftSubmitted`, `expiredAt`, `shownNumber`, the `TimerRing` `totalMs`, the focus effect                       | Drive from `current`/`slots`; `GOTO` handler; Skip disabled when it's the last pending question; End-round button + `Dialog`; focus on `current` changes   |
| `src/components/ProgressDots.tsx` (+ css, test)                                                                                         | `DotStatus`, `ProgressDots`                                                                                                                            | Add the `skipped` status, `onSelect(index)`, nav/list semantics                                                                                            |
| `src/lib/feedback.ts`, `src/screens/AnswerFeedback/AnswerFeedback.tsx`                                                                  | `feedbackFor`, `FeedbackVM`                                                                                                                            | Question number prefix, `revisit` and `lastPending` kinds (ADR-0005)                                                                                       |
| `src/screens/RoundIntro/RoundIntro.tsx`, `HowToPlay/HowToPlay.tsx`, `Home/Home.tsx`, `Stats/Stats.tsx`, `RoundResults/RoundResults.tsx` | Copy, time display                                                                                                                                     | See the copy table; Results shows "answered on revisit" when `skips > 0`                                                                                   |
| `src/mocks/index.ts`, `src/screens/AnswerFeedback/FeedbackPreview.tsx`                                                                  | Mock VMs                                                                                                                                               | New shapes and chip kinds                                                                                                                                  |

## Test cases required

**Unit (Vitest, table-driven): `src/test/round-*.test.ts`**

1. `durationFor`: easy 120 000, medium 90 000, hard 60 000, mixed 90 000. `DAILY_TOTAL_MS === 270 000`. Relaxed → `endsAt === null`.
2. `START` sets `endsAt = now + durationFor(difficulty)` for each difficulty. `EXPIRE` at `endsAt − 1` is a no-op; at `endsAt` it finishes.
3. `nextPending`: every row of the examples table, plus frontier-first after a manual GOTO and cyclic wrap-around.
4. `SKIP` on the only pending question → same state reference. `canSkip` is false.
5. `GOTO` to answered, unanswered or current → same reference. `GOTO` to skipped → the old current becomes skipped (`skips++`) and the draft is cleared.
6. `SUBMIT` on a revisited skipped question → answered, with `skips` kept. Answered slots are never changed by any action (property-style check over random action sequences with a seeded RNG).
7. Round completes only when no skipped or unanswered remain. Finalised `records` are in question order with the correct kinds and `atMs`.
8. `EXPIRE` with a draft on (a) the frontier and (b) a revisited skipped question → that question is answered; the rest finalise as skipped or unanswered. An empty draft → its status is kept.
9. `SUBMIT`/`SKIP`/`GOTO` after the deadline → behaves as `EXPIRE` with the draft.
10. `FINISH`: rejected while an unanswered slot remains; in relaxed mode with only skips left → `endReason 'ended'`.
11. Invariant check after every action in the property test (invariants 1–4).
12. `resumeRound`: resumes at `current` with the draft; past the deadline Daily → finalised with the draft scored, Unlimited → discarded; any invariant violation → `invalid`.
13. Stats: time used/left per difficulty; relaxed excluded; tie-break order; skipped-at-finish counted in category stats.

**Storage (`src/test/progress.test.ts`)**

14. Frozen v1 `active-round` (mid-round with a skip) → v2: `durationMs` 60 000, `skips` 1, `current` = frontier. A v1 round whose records are all filled but include skips → resumes on the first skipped question.
15. v1 `history`/`daily` → v2 with `durationMs` and `skips`. Stats are unchanged for migrated data.
16. Newer `v` → ignored, with fallback. A corrupt v2 key → backed up and reset for that key only.

**Component (Testing Library)**

17. `ProgressDots`: only skipped dots are buttons (by role and name), with `onSelect` called with the index. Answered and unanswered dots are not focusable.
18. Gameplay: Skip is disabled on the last pending question; the End-round dialog flow; `TimerRing` `totalMs` equals the round's duration; the live region announces revisits.

**E2E (Playwright, `page.clock`, both projects, 5× repeat)**

19. Unlimited Easy: skip Q2 and Q4, answer the rest → auto-cycles to Q2 then Q4 → completes. Score as expected. Total time budget 2:00.
20. Manual return: skip Q1, click its dot from Q3, answer → returns to the frontier (Q4).
21. Daily Hard expires at exactly 60 s while typing on a revisited question → the draft is scored. Daily Medium expires at 90 s, Easy at 120 s.
22. Reload mid-revisit → same question, same draft, correct remaining time.
23. Seeded v1 `active-round` in storage → loads and resumes (migration), with no corrupt backup written.
24. Copy: Home, HowToPlay and RoundIntro show per-difficulty durations. The DailySummary share text is unchanged in format (`/ 60`, `/ 180`, question-order tiles).
25. axe: no serious violations on Gameplay with a skipped, focusable dot.

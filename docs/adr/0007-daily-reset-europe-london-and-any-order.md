# ADR-0007: Daily reset at midnight Europe/London, any-order difficulties, committed schedule

Status: Accepted (prototype) · Date: 2026-12-08 · Supersedes in part: [ADR-0003](0003-daily-question-selection.md) (§1 date key, §2 schedule shape and eligibility), [ADR-0006](0006-difficulty-timers-and-skip-return.md) (streak "local date"), [critique](../brief-critique.md) #4, #14, #18 · Implements: [PRD](../../PRD.md) v1.1 §5.1

## Context

Product decision (PRD v1.1, 2026-12-08):

1. The Daily resets at **midnight Europe/London for every player**, following UK daylight saving. The challenge date is the London calendar date, not the device date.
2. Easy, Medium and Hard can be played **in any order**.

ADR-0003 chose the player's local date (Wordle model) and a committed schedule. Neither half is implemented: `src/domain/dateKey.ts#dateKeyFromInstant` uses device-local time, and there is no `scripts/generate-daily-schedule*` or `src/data/daily-schedule.json`. The seed bank is 18 `draft` questions, so the `verified`-only rule in ADR-0001/0003 leaves the Daily empty without a fallback.

The daily key is a **one-way door**: it keys stored Daily results, streaks, share text, and later the server's `daily_challenges` rows.

## Decision drivers

| Driver                                                  | Implication                                                    |
| ------------------------------------------------------- | -------------------------------------------------------------- |
| One shared Daily for all players (PRD §3.1, §5.1)       | Same key at the same instant everywhere → a fixed zone         |
| Future leaderboards and challenge links (PRD §6)        | Client and server must agree on the key without negotiation    |
| DST correctness                                         | No hand-rolled offsets; use IANA zone data                     |
| Content immutability after publication (PRD §5.1, §8.4) | A date's questions and their content are pinned when scheduled |
| Domain purity (AGENTS.md)                               | Key derivation is a pure function of an injected instant       |

## Options considered

| Option                                     | Same Daily for everyone at the same instant | DST                     | Fits server authority                         | Notes                                                           |
| ------------------------------------------ | ------------------------------------------- | ----------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| Device-local date (ADR-0003)               | No, ~24 h spread                            | Device handles it       | Poor: the server must trust the client's zone | Breaks shared leaderboards                                      |
| UTC date                                   | Yes                                         | None                    | Good                                          | Rolls at 00:00/01:00 UK time; rejected by product               |
| **Europe/London date via `Intl` (chosen)** | Yes                                         | Correct via IANA data   | Good: the server runs the same function       | Rolls mid-day for players far from the UK (accepted by product) |
| Fixed offset (UTC+0 always)                | Yes                                         | Wrong for half the year | Good                                          | Off by one hour during BST                                      |

## Decision

### 1. Daily key

```ts
// src/domain/dateKey.ts (pure: the caller passes the instant from Clock)
export const DAILY_TIME_ZONE = 'Europe/London'
export function dailyKeyFromInstant(ms: number): string // 'YYYY-MM-DD'
export function nextDailyResetAt(ms: number): number // epoch ms of the next London midnight
```

- `dailyKeyFromInstant` uses `Intl.DateTimeFormat('en-GB', { timeZone: DAILY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts()` and assembles the parts. Don't rely on a locale's joined format string. Cache the formatter at module level.
- `nextDailyResetAt`: London midnight is always 00:00 UTC (GMT) or 23:00 UTC the previous day (BST). Take the next London date, test both candidates, and return the earliest instant whose key equals that date. UK transitions happen at 01:00 UTC, so midnight always exists exactly once. No gap or overlap handling needed.
- The device-local `dateKeyFromInstant` is removed (or renamed) so nothing keys Daily data by device date. `daysBetween`/`addDays` stay calendar arithmetic on keys.
- Runtime support: IANA zones are available in all target browsers and in Node 22 (full ICU by default). If `Intl` throws for the zone, the app shows an error state for the Daily, not a silent UTC fallback.
- `useToday` re-evaluates on `visibilitychange` and at `nextDailyResetAt` (one timeout, re-armed). `NextDaily` counts down to `nextDailyResetAt`.

### 2. Binding and streaks

- A Daily round is bound to the key at `START` and finishes under it, even after the reset (unchanged from ADR-0003 §4).
- Streaks are computed over **Daily keys** (London dates). One completed Daily round on a key maintains the streak; `ended` counts as completed (ADR-0006). Unlimited and Relaxed rounds never affect streaks.

### 3. Any order

- No gating between difficulties. Each is one attempt per key, consumed at `START`.
- Daily summary unlocks when all 3 are finished. Before that, Home and Daily summary show unplayed difficulties as **"Not played"**, never `0` (PRD §6.2), and the combined total counts only played rounds, shown as "x / 180 · n of 3 played".

### 4. Committed, append-only schedule

`scripts/generate-daily-schedule.mjs` writes `src/data/daily-schedule.json`:

```jsonc
{
  "schemaVersion": 1,
  "timeZone": "Europe/London",
  "salt": "t10-daily-v1",
  "entries": {
    "2026-12-09": {
      "generatedAt": "2026-12-08T10:00:00Z",
      "prototype": true, // contains non-approved questions (see §5)
      "easy": [{ "id": "geo-largest-countries-by-area", "contentVersion": 1 } /* 6 total */],
      "medium": [/* 6 */],
      "hard": [/* 6 */],
    },
  },
}
```

- **Frozen refs:** each slot pins `id` + `contentVersion` (new question field, plan M4a). Order in the array is question order in the round.
- **Append-only:** the script extends N days ahead (default 30) from the latest entry, never edits or removes an existing key, and exits non-zero if a run would change one. Content-lint asserts entries are well-formed, contiguous and reference known ids. Edits to existing entries are caught in review (AGENTS.md), not by a git-diff test.
- **Selection** reuses `src/domain/daily/select.ts` (seeded, distinct categories where possible, no-repeat window relaxed with a warning). The pool is small, so repeats are expected in the prototype.

#### 4a. No-repeat window (amended 2026-12-21; one pool since ADR-0018)

The window above was described but not wired: every day was an independent draw, and the committed 90 days reuse 126 questions (1,240 of 1,620 slots repeat within 7 days).

- **Superseded in part by ADR-0018:** one pool, so one window, `min(60, floor(n / 18) − 1)`. The per-tier text below is the original rule.
- **Superseded in part by ADR-0032:** two pools, Easy (6 a day) and the rest (12 a day), each with its own window.
- **Superseded in part by ADR-0051:** one window per difficulty again, `min(60, floor(n / 6) − 1)`. If rested questions run out, the ones used longest ago come back first.
- **Per tier, from its size.** A question stays out for `W = min(60, floor(n / 6) − 1)` days after it is used, where `n` is the tier's eligible questions (`noRepeatDays`). That is the longest window that still leaves a full round of unused questions every day, so the window can always be met from the tier itself.
- **History counts.** The window looks back over existing entries as well as the ones being added, so separate runs of the script respect each other.
- **Fresh first.** A round fills from unused questions (spreading categories among them) before any resting question, and borrowing from another tier does the same.
- **Warnings, not failures.** The script warns when a tier is below 186 eligible questions (a 30-day window) and for every repeat it still had to allow (a tier under 6 that borrows). It does not refuse, because the prototype must keep generating.
- **Existing entries are unchanged** (append-only); the window applies to days added from now on. Selection for a date depends on the entries before it, so the same file and bank still give the same result.

#### 4b. Regenerating future prototype days (staging only, amended 2026-12-21)

The committed days were drawn from a 126-question pool before the bank reached 1,000. To use the new questions before the last day (2027-03-07), prototype days after today may be generated again. This is the only exception to append-only, and it cannot reach production:

- **File:** `npm run schedule:daily -- --regenerate-from <date>` (`regenerateFrom`) drops the entries from `<date>` on and generates the same number of days with the current bank and §4a. It refuses `<date>` on or before today, and refuses if any dropped entry is not `prototype: true`. Production imports never publish prototype days (§5).
- **Staging database:** `content-import --promote-drafts --replace-future-days` (staging pre-deploy, and `npm run staging` locally) deletes and republishes a published day only when it is **after today**, its pins differ from the file, and no player has an attempt on it. A differing **today** is kept as published and counted (`todayKept`). The insert-only triggers are disabled and re-enabled inside the import transaction; DDL is transactional and takes an exclusive lock, so no other session sees them off. The flag requires `--promote-drafts`, so it inherits its guards (`DEPLOY_ENV=staging` and a `*_staging` database); CI checks that it is refused otherwise.
- First use: 2026-12-21, regenerating 2026-12-22 to 2027-03-07 (76 days). Easy no longer repeats within 61 days. Medium (38 questions) and Hard (30) still return after 6 and 5 days until those tiers grow.

- **Runtime:** `getDaily(key)` resolves the pinned ids from the full bank (retired included). If the entry is missing or an id is unknown, the existing seeded fallback runs and the result is marked `source: 'fallback'`.
- **Content drift:** if a pinned `contentVersion` differs from the bank's current value, the prototype still serves the current content (it bundles one version only) and content-lint emits a warning listing the affected dates. The generator refuses to append while any future-dated entry pins a stale version.

### 5. Draft questions: prototype schedule only

- The generator accepts `--allow-draft` and marks those entries `"prototype": true`. Without the flag, only `approved` (today `verified`) questions are eligible.
- Prototype entries are **never imported** into the production database. The production schedule starts at launch with approved content only.

### 6. Mapping to server authority (M5)

| Prototype                                        | Server                                                                                                                                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dailyKeyFromInstant(clock.now())` on the client | The same function, on the server clock. The client key is display-only; the server rejects a start for any key other than today's                                                                         |
| `daily-schedule.json` entries                    | `daily_challenge(date_key, difficulty, published_at)` + `daily_challenge_question(date_key, difficulty, position, question_id, content_version)`, insert-only (no UPDATE/DELETE grants on published rows) |
| Pinned `contentVersion`                          | `question_version(question_id, content_version, payload)`; rounds score against the pinned version, so later edits never change a published Daily                                                         |
| Consumed-at-START in localStorage                | Unique `(player_id, date_key, difficulty)` on `round`, created at start                                                                                                                                   |
| `nextDailyResetAt`                               | Returned by `GET /daily/today` with the questions (no answers)                                                                                                                                            |
| Local streak over keys                           | Server streak over `date_key`, same rule                                                                                                                                                                  |

Import of local history ("sync my progress") maps by `(dateKey, difficulty)`. Results stored before this ADR (device-date keys) are flagged as legacy on import and don't count toward server streaks or leaderboards.

## Consequences

- **Migration:** stored `daily` results keep their existing device-date keys; no rewrite. For UK players nothing changes. Players elsewhere may see one day with a gap or a double at the switch, which can break or extend a streak once. Accepted for the prototype; no storage version bump.
- Players far from the UK get the new Daily mid-day (for example 19:00 in New York in winter). Product accepted this for one shared Daily.
- Device-clock tampering can still unlock future dates on the client. Accepted until the server owns the key.
- With 18 seed questions, every scheduled day uses the same 18 questions. Content volume, not this design, is the limit (critique #15).
- Tests: table-driven `dailyKeyFromInstant` cases at 22:59/23:00/23:59 UTC and 00:00 UTC on both sides of the 2026-03-29 and 2026-10-25 transitions; `nextDailyResetAt` across both; generator append-only refusal; e2e with `page.clock` set to 23:30 UTC in summer (already tomorrow in London) and a `timezoneId` of `America/New_York` to prove the device zone is ignored.

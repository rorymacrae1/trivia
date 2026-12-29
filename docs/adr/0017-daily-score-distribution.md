# ADR-0017: Anonymous Daily score distribution ("where you placed")

Status: Proposed · Date: 2026-12-20 · Implements: PRD §6 (competition) and FR-020 in its anonymous form · Related: [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) (London dates), [ADR-0009](0009-guest-identity-and-sessions.md) (guests, export and delete), [ADR-0010](0010-server-authoritative-rounds.md) §5 (finalisation, `leaderboard_eligible`), [ADR-0011](0011-data-model.md) (`daily_progress`), [ADR-0012](0012-scale-and-capacity.md) §7 (global top-N deferred), [ADR-0015](0015-background-jobs.md) (jobs)

## Context

The PRD asks for leaderboards, but every player today is a guest. A named public board needs accounts, unique handles, profanity filtering, takedowns and an age policy before it can launch (UK GDPR applies). None of that exists, and none of it is needed to answer the question most players ask after a Daily: "how did I do against everyone?"

This ADR adds the **anonymous** half of global competition: after a player finishes a Daily difficulty, show a histogram of everyone's scores for that day with a marker for where the player landed, and a percentile ("better than 63% of players"). No names, no ranks, no list of players. Guests get it, so it works from the first day of API mode. A named board stays a later, opt-in layer for registered players (separate ADR).

## Decision

### 1. What is shown

For a London date `D` and a difficulty `easy | medium | hard`, or `combined`:

- A histogram of final scores (0–60 per difficulty, 0–180 combined) over the **cohort** (§2).
- The player's own score marked on it, and their percentile (§3).
- Text and a data table that say the same thing, so the chart is not the only carrier (WCAG 2.2 AA).

It is shown only after the player has finished that difficulty (the combined curve after all three). Nothing in it depends on answers or question content.

### 2. Cohort

A finished round counts once, in the cohort of its `daily_date`, when all of these hold:

| Rule                                                                                            | Why                                                                                                                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `mode = 'daily'`, `source = 'live'`, `timing = 'timed'` (`leaderboard_eligible`, ADR-0010 §5.1) | Imports and Relaxed rounds are not comparable                                                                                              |
| First and only attempt                                                                          | `round_daily_attempt_key` already guarantees one live attempt per player, date and difficulty                                              |
| The day's challenge is not a prototype day                                                      | Draft questions must never feed a production curve. Staging and production are separate databases, but the guard must also hold inside one |
| `combined` counts only players who finished all three                                           | "Not played" is not zero (PRD §6.2)                                                                                                        |

### 3. Percentile definition

With `below` = players in the cohort with a lower score, `equal` = players with the same score (including the viewer) and `total` the cohort size:

`beat = (below + equal / 2) / total` (mid-rank, so ties split evenly and the top scorer is not "100%").

Shown as "Better than N% of players" and as the band "Top M%" where `M = 100 − N`, never both rounded in contradictory directions. The function is pure and lives in `packages/domain` (`percentile.ts`) with table-driven tests: empty, single player, all tied, all zeros, 0 and the maximum score.

### 4. Small cohorts

A percentile over a handful of players is noise and can point at one person. Constants in `packages/domain`:

| Cohort size | Shown                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| < 50        | No curve or percentile. "The curve appears once 50 players have finished today." The player's own score is still shown |
| 50 – 499    | Histogram, percentile rounded to the nearest 5%                                                                        |
| ≥ 500       | Histogram, whole-number percentile                                                                                     |

Counts per score are shown only above the 50 threshold.

### 5. Storage: derived counts, not a ranking query

```
daily_score_bucket (
  daily_date  date      not null,
  difficulty  text      not null,  -- easy | medium | hard | combined
  score       smallint  not null,  -- 0..60, or 0..180 for combined
  players     integer   not null,
  primary key (daily_date, difficulty, score)
)
```

- At most 61 + 61 + 61 + 181 rows per day. A read is a primary-key range scan.
- It holds **no player reference**: it is an aggregate, so it is not player-owned data and is not in the export (ADR-0009 §7). Deleting a player leaves their count in the bucket, which carries no personal data (the §4 threshold covers re-identification). Because it references no player, the existing player-data fitness rule leaves it out without an exemption.
- **Writes** happen in the same transaction that finalises a Daily round (ADR-0010 §5): `insert … on conflict do update set players = players + 1`, for the difficulty and, when the third difficulty completes, for `combined`. The count is exact and cannot drift from the round.
- **Reconcile job** (ADR-0015, daily, `progress.reconcile_buckets`): re-derive the last five final days (at least two days old, so no finishing round can race the read) from `daily_progress` and correct any difference. A mismatch is logged and corrected; a recompute is also how excluded (flagged) scores will be removed later.
- Hot-row contention is not a concern at the ADR-0012 scale (10k DAU is a few writes per second across 300 rows); the reconcile job is the escape hatch if it ever is.

Rejected: ranking at request time over `daily_progress (daily_date, total_score DESC)`. It works at 10k players but is O(n) per request at 1M, and each request touches player rows.

### 6. API

`GET /api/v1/daily/distribution?difficulty=easy|medium|hard|combined[&date=YYYY-MM-DD]` (`date` defaults to today, London).

```
{ date, difficulty, max,
  cohort: number | null,      // null below the minimum, or until the viewer has finished
  buckets: number[] | null,   // length max+1; same conditions
  you: { score, beatPercent, topPercent, detail } | null }
```

- Needs no account: a guest session is enough, and no session or no player is ever created by a read.
- **Hidden until finished:** `cohort`, `buckets` and `you` are null until the viewer has finished that difficulty (`combined`: all three). The server enforces it, so the counts are not a preview of the day. A viewer's overdue round is finalised first, like `/daily/today`.
- `beatPercent` and `topPercent` are null below 50 finishers (`detail: 'none'`); the viewer's own score is still returned.
- `date` may be today or a past day; a future date is `400 future_date`. A day is treated as final two days after it ends (a round started at 23:59 settles after midnight and still counts to its start date).
- `Cache-Control: no-store`, like the other reads. The query is a primary-key range of at most 181 rows.
- Contracts and `openapi.json` in `packages/contracts`.

### 7. SPA

- A `ScoreCurve` component (SVG, tokens, no chart library) on the Daily results and the Daily screen's finished state: one smooth, filled curve with the player marked on it, a text summary, and a collapsed data table of at most 30 rows. There are no bars. Each score is spread over its neighbours (`curveSpread`), more widely the fewer the players, so a small cohort makes one broad hump. The curve is always drawn from the real counts, never a stand-in bell. It ends a little above the day's best score (`curveEnd`), not at the maximum, so a good score isn't stuck in its left half.
- Through `PlayerViews` (`src/data/views`): the API implementation calls the endpoint; the **local implementation returns null** and the component renders nothing. Local scores are never submitted.
- Respects `prefers-reduced-motion`. No animation is needed.

### 8. Privacy and abuse

- No personal data is added, shown or exported. The only thing a player sees about others is counts.
- Guest accounts are cheap, so a script could skew a curve. Existing rate limits on guest creation stay. There are no prizes, so the incentive is low; the reconcile job (§5) plus an exclusion list is the later remedy, tied to anomaly detection in the named-board ADR.
- The share card ("Top 12% on today's Daily") is a later step and contains no name.

## 9. Percentile history and the share line (M11e)

- `GET /api/v1/me/percentiles` (`no-store`) lists the session player's last 30 **final** Dailies, newest first: days with all three difficulties finished and at least `BUCKETS_FINAL_AFTER_DAYS` (2) days old, so the reconcile job has settled the counts. Each day carries the combined score and the §4 placement (`beatPercent`/`topPercent` are null below 50 finishers). No session returns an empty list. Nothing about other players is returned beyond the counts-derived percentile.
- The Stats screen shows "How you rank" (`PercentileTrend`: a line of "better than N%" per day, an accessible summary, and a table) only when at least one day has a percentile. Days without one appear in the table as "Not enough players".
- The share text gains `Top P%` only for Daily rounds and the Daily summary, only when `topPercent` is a whole number from 1 to 100, and never for Unlimited. It holds no name.
- Local mode has no scores, so both are empty there.

### Threshold review (after about a week of real data)

Look at, per final day and difficulty: the cohort size against `MIN_COHORT` (50) and `EXACT_COHORT` (500); how many days stay below 50; the share of players who finish all three (the size of `combined` against the others); score spread (if most scores share a few values the 5-point banding hides the shape); and whether reconcile ever changed a count (drift means the finaliser write is wrong). Change the constants only from this, in a follow-up ADR note.

## 10. Testing with a handful of players (amendment 2026-12-21)

With a few testers the real minimum of 50 hides the curve, and lowering it everywhere would be wrong: with three players the per-score counts and the percentile show each player's exact score to the others, which is what the minimum prevents (§8). Two staging-only aids, production unchanged:

1. **Synthetic counts.** `npm run staging:seed-buckets -- [--date D] [--players N] [--clear]` writes a deterministic bell curve into `daily_score_bucket` for one London date. It refuses without `DEPLOY_ENV=staging` and a database name ending `_staging`, sets counts instead of adding (idempotent), and holds no player data. Testers then see a populated curve and a percentile, and nobody's score is exposed to another tester. The reconcile job (§5) re-derives a day from real rounds once it is final, which removes the seed: re-run the script for a new day.
2. **Lower minimum.** `DISTRIBUTION_MIN_COHORT` (default and maximum 50) sets the finishers needed before the curve shows. Config refuses a value below 50 when `NODE_ENV=production` unless `DEPLOY_ENV=staging`. The hosted staging API sets 3 in `render.yaml`; testers there see each other's exact scores, an accepted trade-off for a closed test group. The response carries `minCohort`, so the note ("appears once N players have finished") is always true. `MIN_COHORT` (50) stays the constant in the domain package; the threshold review above still decides the production value.

## Consequences

- Guests get a global comparison with no accounts, handles, moderation or age gate, and the later named board can add to it without replacing it.
- It does not give head-to-head competition or aspirational top-player names. Friends and challenge links (PRD §6.4–6.5) and an opt-in named board cover those, in separate ADRs.
- The percentile is only meaningful with traffic. Below 50 finishers the feature shows the player's own score and a note. In staging, with a handful of testers, it will normally show that state, so staging tests seed the buckets directly.
- Percentiles move during the day as more players finish, so history views (step 2) read final days only.

## Open items

- Whether `combined` should also cover players with two of three difficulties finished. Default: no.
- Final values for the §4 thresholds; revisit after the first real week of data.

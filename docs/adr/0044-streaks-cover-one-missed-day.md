# ADR-0044: Streaks cover one missed day

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0010](0010-server-authoritative-rounds.md) §6, [PRD](../../PRD.md) §5.2 · Related: [ADR-0029](0029-play-more-and-catch-up.md), [ADR-0011](0011-data-model.md)

## Context

Achievements are coming, and three of them are for streaks. As the rule stood, one missed day took a streak to nothing, which punishes a day off. Children are likely to play, so a streak shouldn't be something to be afraid of losing.

## Decision

**1. The rule.** One missed day is covered automatically, at most once in any seven days. Two missed days in a row always end the streak. The covered day isn't counted: play Monday, miss Tuesday, play Wednesday, and the streak is 2. Seven days are measured from one missed day to the next, so a player who misses every Sunday keeps their streak.

**2. Nothing to manage.** There is no stock of rest days, nothing to buy or earn, and no warning that one has been used. Home and the Daily summary say "You missed yesterday, and your streak is safe." on the day after, and nothing more.

**3. Catching up still doesn't count.** A catch-up never reaches `daily_progress`, so it neither repairs a streak nor changes what is covered ([ADR-0029](0029-play-more-and-catch-up.md)).

**4. One sum.** `computeStreakRecord` in `@t10/domain` works through the played days from first to last, covering each single missed day it is allowed to. The API and the browser-only version both use it. The result depends only on the set of days, so rounds that finish out of order still agree.

**5. What is stored.** `player_streak` gains `current_rest_date`, the last missed day the current streak carried over. Without it, the API would need the whole history to say whether today can still carry the streak on. `GET /api/v1/daily/today` gains `streak.rested`, which older servers leave out.

**6. Past streaks.** A daily job, `progress.reconcile_streaks`, re-derives every stored streak from `daily_progress` and corrects the ones that differ. Its first run after the release moves everyone to the new rule. No longest streak goes down, because every run under the old rule is still a run under this one.

## Alternatives considered

- **A stock of "freezes" to earn or buy.** Common elsewhere. Rejected: something to manage and to run out of, and it makes the streak itself something to sell.
- **Let a catch-up repair the streak.** Rejected: it turns a missed day into a job to do, and catch-up is likely to become paid.
- **Recalculate inside the migration.** Rejected: it would write the rule a second time, in SQL, and the two could disagree.

## Consequences

- A streak is now the number of days played in a run, not the number of calendar days it spans. The "three-day streaks" line in the player report still means three days in a row.
- Until the job's first run, a player who hasn't finished a Daily since the release can see their streak worked out from the old row.
- The job reads every player's Daily dates once a day. That is small now; at scale it can be limited to players active since the last run.

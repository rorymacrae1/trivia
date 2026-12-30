# ADR-0037: Monthly league seasons, and three more views

Status: Proposed · Date: 2026-12-27 · Builds on: [ADR-0019](0019-sign-in-and-weekly-leagues.md) §1, §8 · Related: [ADR-0024](0024-bot-protection.md) §3

> **Amendment 2026-12-30 ([ADR-0046](0046-weekly-leagues-and-levels-on-every-view.md)).** The season is a week again, shown as Weekly, and every view can be ranked by one difficulty. The views below otherwise stand.

## ContePoints this month (ADR-0019), by level toot

The league ran Monday to Sunday and showed that week only. A week is short for people who play a few days of it, and a player who scores well but plays seldom has nothing to lead.

## Decision

### Season

- A league season is a **calendar month** in London dates, named by its first day. It replaces the Monday to Sunday week of ADR-0019 §1 everywhere: points, places, who moves up or down, and review (ADR-0024 §3).
- Everything else in ADR-0019 holds with "season" for "week": placed after the first Daily of the season, up to 30 players, settled from 10 minutes after it ends.
- Tables, columns and the API's `week`/`lastWeek` keep their names. Renaming them would break installed apps and gain nothing.
- **Changeover.** The last Monday week settles on its own Sunday. Its players are placed in December's season by the hourly job, and December counts from the day each joined. A season is settled from the league it was played in, so nobody moves twice for the same days.

### Views

The league screen offers four views of the **same players**, the ones in this season's league.

| View            | Ranks by                                     | Level?                 | Moves anyone |
| --------------- | -------------------------------------------- | ---------------------- | ------------ |
| Today           | Points in today's Daily                      | Whoever finished first | No           |
| **This season** | Points this month (ADR-0019), by level too   | ADR-0019 §3            | **Yes**      |
| All time        | Daily points since joining leagues           | Fewer days played      | No           |
| Average per day | Those points per day **played**, one decimal | More days played       | No           |

- The screen opens on This season.
- Points count from the day of joining, for the reason in ADR-0019 §6.
- The average is per day played, so a day off doesn't lower it. One good day can therefore lead; the days played are shown beside it.
- A season that a review upheld (ADR-0024 §3) adds no points to any view.
- `GET /api/v1/league` gains `records: { today, allTime, average }` (additive, optional in the contract). All are read from `daily_progress`.
- A Days in a row view was built and dropped before release. Nobody's streak is shown to others, and `/privacy` (name, points and days played) already covers these views.

## Consequences

- All time covers this season's league, not every player. A board of everyone would need its own query and paging.
- The read grows with days played: at most 30 players, one row a day, by primary key.
- Moving up or down now takes a month, and someone who starts late in the month has less time to climb. Today and Average per day give them something to lead.
- One day of 170 points or more holds the whole month for review. The rules were set for a week and may need tuning.
- Migration `0035` only widens two checks: a league can start on the 1st, and points go up to 5,580 (31 days of 180).

# ADR-0046: Weekly leagues again, and every view by level

Status: Proposed · Date: 2026-12-30 · Replaces: the season of [ADR-0037](0037-league-views.md) · Builds on: [ADR-0019](0019-sign-in-and-weekly-leagues.md) §1, §7, [ADR-0040](0040-private-leagues.md)

## Context

ADR-0037 made the league season a calendar month. Rory asked for it to be weekly, and called that, and for every view of the main and private leagues to offer Overall, Easy, Medium and Hard. Only the main league's season had them.

## Decision

### The week

- A league season is a **week, Monday to Sunday** in London dates, named by its Monday, as in ADR-0019 §1. It decides points, places, who moves up or down, and review (ADR-0024 §3). The screen calls the view **Weekly**.
- Private leagues use the same week.
- **Changeover.** December 2026, the only monthly season, ends on Sunday 27 December (`MONTH_SEASON` in `@t10/domain`). The hourly job settles it on 1 to 27 December, and the first week starts on Monday 28 December, so every day counts once.
- This has to be live before 1 January 2027. The monthly server would settle December on all 31 days and start a January season; released after that, `MONTH_SEASON` and the first week must be moved first.
- The private leagues' API keeps the name `season`, which installed apps read. No table or check changes.

### Levels

- Today, Weekly, All time and Average per day each rank by all points or by Easy, Medium or Hard alone. The level stays chosen when the view changes.
- A day counts for a level only when that level was played, for points per day as well.
- Only Weekly on Overall moves anyone.
- `GET /api/v1/league` gains `levelRecords`, and a private league gains `levels`. Both are additive and optional: without them the app hides the level buttons on those views.

## Consequences

- Someone who starts late has a week, not a month, to wait for a fresh table.
- When two players are level on Today for one difficulty, the order goes by when their Daily last changed, which another difficulty can move. The screen doesn't claim otherwise.
- A private league answer holds 16 tables instead of 4: at most 480 short rows.

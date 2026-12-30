# ADR-0047: Between two league weeks

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0019](0019-sign-in-and-weekly-leagues.md) §5, §6 · Builds on: [ADR-0046](0046-weekly-leagues-and-levels-on-every-view.md)

## Context

Last week's results decide this week's league, so nobody has a table until they are settled. The job that settles them ran on the hour, too early at midnight, so the wait was until 01:00 every Monday. Meanwhile the whole scoreboard went, Home dropped its league card, and the only button left deleted the player's results. Rory asked for this to be put right.

## Decision

- **`league.settle` runs every ten minutes** (`ten-minutes` in the job schedule), so a week is settled at 00:10 London time. The ten minutes stay: a Daily started at 23:59 may still be running, and nobody should move down before their score is in.
- **Last week's table stays** until the player has a place this week, with every view and level. `GET /api/v1/league` sends it as `lastTable` while `waiting`; `final` says whether its results are in. Today's points are on it at once. Once settled it shows what did happen, which review can change (ADR-0024 §3).
- **It says when.** `resultsAt` is there only while results are being added up: 00:15, five minutes after the job. The app shows it on the player's own clock, says that this week's points are safe, and names no time once it has passed.
- **A name on last week's table can be reported** while that table is the one shown (ADR-0041).
- **Leave leagues is in Settings**, next to Sign out and Delete account.
- **Home's league card stays** for everyone in leagues, with a line on what is happening.
- **A first league week has its own line** (amendment 2026-12-30). `firstWeek` says the player joined this week. Seven players who joined from 28 to 30 December, before weeks went live, had been put in December's league and were told they came 8th to 14th "last week" with 0 points. A league that ended before the player joined is now never shown as theirs.

These fields are additive and optional. An installed app that doesn't know them works as before, and the new app against an older server shows only the message.

## Consequences

- The job runs 144 times a day instead of 24. With nothing to settle it is two short queries.
- Since [ADR-0050](0050-a-place-comes-with-joining.md) everyone has a place as soon as last week is settled, so last week's table goes at 00:10 on Monday for everyone.
- Opening Settings asks for the league once more, to know whether there is anything to leave.

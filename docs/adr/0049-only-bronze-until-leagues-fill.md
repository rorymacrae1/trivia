# ADR-0049: Only Bronze until there are enough players

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0019](0019-sign-in-and-weekly-leagues.md) §4, [ADR-0046](0046-weekly-leagues-and-levels-on-every-view.md) · Related: [ADR-0048](0048-medals.md) §7

## Context

13 people were playing in the first week, and three who had moved up had a Silver league to themselves. Rory asked for everyone to be in Bronze for now, 100 to a league, and for the other leagues to open only when there are enough people to fill them all.

## Decision

- **`LEAGUE_TIERS_OPEN`, off by default.** While it is off everyone is placed in Bronze, nobody moves up or down, and `league.settle` brings back anyone above it, with their place in the week that is running. Points aren't stored with a place, so none are lost.
- **A league holds 100** (`LEAGUE_SIZE`). The 101st player of a week starts a second Bronze league. When moves are on they keep their share: 7 up and 5 down for every 30 players, so 23 and 16 of 100.
- **When to open them** is a person's choice, because it should not flip back and forth with one quiet week. The server raises the alert `league-tiers` when a week ends with 500 players or more, enough to fill all five.
- **The app says nothing about moving** while they are closed: no arrows, targets or rules about it, and one line on why everyone is in Bronze. It learns this from `leagueTiers` on `GET /api/v1/features`, off when absent.
- **Results stay stored** as they were earned. The API gives past moves as `stayed` while the leagues are closed.
- League legend, The challenger and the League wins medal go on as before. Rising star, Comeback and Tengle champion can't be earned meanwhile, and `/achievements` says so.

## Consequences

- Turning the setting on starts everyone from Bronze, so the leagues above fill over several weeks. If they should be full from the first day, placing people by their points needs building first.
- Turning it off again takes everyone back to Bronze.

# ADR-0050: A place comes with joining

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0019](0019-sign-in-and-weekly-leagues.md) §4, [ADR-0047](0047-between-two-league-weeks.md) · Related: [ADR-0040](0040-private-leagues.md)

## Context

Starting or joining a private league joins the main one too, but the main table showed a player only after their first finished Daily of the week. Three of 15 private league players were missing from it, and Rory asked why. Rory chose to show people as soon as they join.

## Decision

- **Joining gives a place at once**, and `league.settle` gives everyone who has joined a place in the new week as soon as the last one is settled. They have 0 points until they play, and come after everyone who has played.
- **Only those who played count.** The number of places that move, a win (three players or more), and the alert that enough people play to open the other leagues ignore the rest. Someone who didn't play stays in their league, isn't told how they came, and gets no achievement for that week.
- The app asks them to play a Daily, on the league page and on Home.
- `GET /api/v1/league` no longer sends `waiting` with the reason `play`. The contract keeps it for apps and servers of different ages.

## Consequences

- People who stop playing stay on the table until they leave leagues, and take up places in it. With 100 to a league and 19 players that is fine; revisit it when leagues fill.
- Last week's table goes on Monday at 00:10 for everyone, where it used to stay until their first Daily.

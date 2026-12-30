# ADR-0029: Play more, and catching up on missed Dailies

Status: Proposed · Date: 2026-12-23 · Amends: [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) (a Daily is playable only on its day), ADR-0010 §2 (round modes) · Related: [ADR-0044](0044-streaks-cover-one-missed-day.md) (a missed day), [ADR-0019](0019-sign-in-and-weekly-leagues.md), [ADR-0026](0026-day-reveal.md)

## Context

A player who misses a day can never play its questions. The owner wants a way back for the last few days, grouped with Unlimited, which is likely to become paid at launch.

## Decision

**1. One section, "Play more".** `/play-more` replaces Unlimited in the navigation. It holds "Missed a Daily?" and Unlimited. `/unlimited` keeps its address.

**2. The last 3 days.** `catchUpDates(today)` in `@t10/domain`, by London date. Days with no published Daily are left out.

**3. Practice only.** A catch-up is its own round mode, `catchup`, carrying the Daily's date. It never touches daily progress, streaks, leagues or the score curve, and it doesn't open that day's distribution or reveal. Once a day has closed its answers can be shared, so counting a late score would make streaks and leagues unfair. It does count in overall stats and history, like an Unlimited round, and a question missed in it can come back in Unlimited (ADR-0027).

**4. Each level once, on the day or since.** A catch-up claims the same `daily_attempt` row as the Daily, so the existing primary key enforces it, concurrent starts included. Leaving mid-round doesn't stop the clock: it resumes, and at the deadline it finishes as expired, like a Daily. Migration 0028 only relaxes three checks on `round`.

**5. API.** `POST /api/v1/rounds` accepts `{ mode: 'catchup', date, difficulty }`; 409 `catch_up_closed` outside the window, `daily_already_played` and `daily_not_published` as for a Daily. The date is checked against the server's clock. `GET /api/v1/daily/catch-up` lists the days and the player's attempts, never questions, and never creates a player. Starting goes through the same route and bot check as any round.

**6. Free for now.** Nothing here is paid. A paywall needs its own ADR: a payment provider, sign-in for buyers, and privacy changes.

## Options considered

| Option                                      | Why not                                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Let a catch-up repair the streak            | Rewards playing with shared answers, and a streak would no longer mean "played every day" |
| Reuse mode `daily` with a flag              | Every existing `mode = 'daily'` check would silently count late rounds                    |
| Reuse mode `unlimited` with fixed questions | Loses the date and the one-attempt rule                                                   |
| The whole archive                           | Uses up questions that return in later Dailies; could be a paid extra later               |
| Call the section "More"                     | Says nothing about what is inside                                                         |

## Consequences

- Deploy the API and web app together: an older client can't read a `catchup` round.
- A small question pool repeats sooner, so a player who catches up may meet a question again in a later Daily; the rest period (ADR-0007 §4a) is unchanged.
- A catch-up started just before midnight on its last day can still be finished from its play page, but the Play more page no longer lists it.

# ADR-0026: Day reveal, how everyone did

Status: Proposed · Date: 2026-12-23 · Related: [ADR-0017](0017-daily-score-distribution.md) (counts, minimum cohort), [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) §4a (questions rest, then come back), [ADR-0010](0010-server-authoritative-rounds.md) (answers stay on the server)

## Context

After a Daily, a player knows their own answers and nothing about anyone else's. "Most people said Russia, nobody found Kazakhstan" is part of the fun of a list game, and a reason to come back the next day. The server already records, for each answer, which Top 10 rank it scored (`round_answer.matched_rank`).

## Decision

**1. What is published.** For each question of one London Daily and difficulty: the Top 10 answer the most players found and the one the fewest found, each with a rounded share of the day's players. Only canonical answer names from the question bank. Never what a player typed, a name, a round id or a count of one person.

**2. Who sees it.** Only a player who finished that difficulty on that day, and only after the day is over (the London date has passed). Questions come back in later Dailies after their rest (ADR-0007 §4a). The reveal says which answers are in the Top 10, so it must never reach someone who hasn't already seen them. A player who finished the round has seen them on the results page.

**3. Minimum cohort.** Hidden below `DISTRIBUTION_MIN_COHORT` players (50 in production, ADR-0017 §4), so a share can't be traced to a few people.

**4. What counts.** Finished, live Daily rounds of that date and difficulty. Rounds brought in by history import are left out, because they weren't played on the day. A final answer counts once: a second guess replaces the first.

**5. Ties.** The higher-placed answer wins a tie (#1 before #2), so the pick never depends on read order. When nobody found anything, there is no "most found". "Fewest found" with 0% reads "Nobody found".

**6. Where.** `GET /api/v1/daily/reveal?date&difficulty` (progress module; the counting query lives in the rounds module, which owns `round_answer`). It is shown on the Daily summary of a past day, for the levels the player finished. Home links to yesterday's summary when yesterday was played. In local mode there is nothing to show: scores never leave the device.

## Options considered

| Option                               | Why not                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------- |
| Show it to everyone after the day    | Leaks the answers of questions that will be asked again                   |
| Show it during the day               | Changes while people play, and helps those who wait                       |
| The most typed text, matched or not  | Publishes what people typed, which can be anything                        |
| Store a daily summary table          | Not needed yet: the query reads one day's rounds through an existing index |

## Consequences

- A new read endpoint and contract (`DayReveal`), no new table and no new data collected.
- The privacy notice says players of a finished Daily see totals for that day, without names or typed text (`LEGAL_UPDATED` moved).
- If the query becomes slow with many players, a nightly summary table can replace it without changing the contract.

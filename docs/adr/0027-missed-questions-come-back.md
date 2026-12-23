# ADR-0027: Missed questions come back in Unlimited

Status: Proposed · Date: 2026-12-23 · Amends: Unlimited selection (`selectUnlimited`, ADR-0018) · Related: [ADR-0003](0003-daily-question-selection.md) (the Daily is not affected)

## Context

Unlimited picks fresh questions at random and avoids the player's recent ones. A question the player got wrong is gone for a long time, so Unlimited is practice without learning. Seeing a missed question again a few days later, once the answer has had time to fade, is how people remember.

## Decision

**1. What counts as missed.** A wrong answer (`none`, `extra`, `ambiguous`) or running out of time on it (`unanswered`), in any finished round, Daily or Unlimited. A skip is not a miss. A question the player has scored on since is left out.

**2. When it comes back.** At least 3 days after the round it was missed in (`REVISIT_REST_MS`), newest miss first, from the player's newest 100 answers (`REVISIT_LOOKBACK_ANSWERS`, about 5 days of Dailies), on the server and on the device alike. The answers are kept anyway, for history and stats; this only limits what is read.

**3. How much.** At most one question per Unlimited round (`REVISIT_PER_ROUND`), at a random position. The other five are chosen as before: fresh first, then recent ones when the pool runs out. A missed question can come back although it is in the player's recent list; that is the point.

**4. Only in the chosen categories.** A missed question outside the categories picked for the round isn't used.

**5. The Daily is unchanged.** Its questions are scheduled for everyone (ADR-0003, ADR-0007). This only changes which question a player gets in Unlimited.

**6. Both data sources.** `missedToRevisit` and `selectUnlimited(…, revisit)` live in `@t10/domain`. The API reads the player's recent answers in the transaction that starts the round. Local mode reads this device's stored rounds. With nothing to revisit, selection is exactly as before, and the random generator is called the same number of times.

## Options considered

| Option                                 | Why not                                                             |
| -------------------------------------- | ------------------------------------------------------------------- |
| A separate "practice your misses" mode | Another screen and choice; most players would never find it         |
| Several misses per round               | Unlimited would feel like homework                                  |
| Spaced repetition with growing gaps    | Needs per-question state per player; a fixed rest is enough for now |
| Say "you missed this before" in-round  | Needs a change to the round contract; can be added later            |

## Consequences

- One more read when an Unlimited round starts: the player's newest 100 answers, through the existing round indexes.
- No new table, no contract change, nothing new stored.

# ADR-0035: A miss on Hard halves the score, and the round goes on

Status: Proposed · Date: 2026-12-27 · Amends: [ADR-0020](0020-three-games-easy-medium-hard.md) §4 (Hard is all or nothing), [ADR-0011](0011-data-model.md) (`round_answer`) · Related: [ADR-0010](0010-server-authoritative-rounds.md) §3 (grace), [ADR-0033](0033-suggest-before-scoring.md)

## Context

One miss ended a Hard round at 0. In the staging data to 26 December, 16 of the last 19 Hard Dailies ended that way. In 6 of those 16 the player had won nothing yet, so their Hard round ended before it began, and a Daily can't be played again.

## Decision

A miss on Hard halves the points won so far, and the round goes on. The odd point stays with the player: 9 becomes 5, and 1 stays 1.

- Points won after a miss count in full. A miss with nothing won costs nothing.
- Unchanged: skipping, ending the round and running out of time are safe; an ambiguous answer costs nothing; a half-typed answer is dropped at the deadline; one locked in within the server's grace period counts.
- What a miss took is stored with the answer (`AnswerRecord.lost`, `round_answer.lost`), so the score is points won less points lost, whatever order the questions were answered in. Views send it as `feedback.lost`.
- `busted` is no longer produced. It stays readable, because finished rounds never change: they keep their 0.

## Alternatives

| Option                                      | Why not                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| A miss ends the round, half the points kept | 6 of the 16 wiped rounds would still have ended on 0                       |
| The second miss ends the round, points kept | A first miss costs nothing, and some players still don't see six questions |
| Each miss halves the final score            | Three misses leave an eighth, which is close to a wipeout                  |

## Consequences

- Hard scores before and after this change aren't comparable. Leagues add up Daily scores, so a week that spans the release mixes both.
- A player can take risky guesses first, while there is little to lose, by skipping the questions they know. That costs time on the clock, and is left in as a tactic.
- Migrations 0033 (column and check) and 0034 (grant). A client older than this change plays on correctly but shows the score without the halving until the round ends.
- Tuning knob: `halfLost` in `rules.ts`.

# ADR-0035: A miss costs less on Easy and Hard

Status: Proposed · Date: 2026-12-27 · Amends: [ADR-0020](0020-three-games-easy-medium-hard.md) §2 (Easy's one help) and §4 (Hard is all or nothing), [ADR-0011](0011-data-model.md) (`round_answer`) · Amended by: [ADR-0055](0055-reveal-an-answer.md) (Easy's help and Medium's reveal) · Related: [ADR-0010](0010-server-authoritative-rounds.md) §3 (grace), [ADR-0033](0033-suggest-before-scoring.md)

## Context

One miss ended a Hard round at 0. In the staging data to 26 December, 16 of the last 19 Hard Dailies ended that way, 6 of them before the player had won anything, and a Daily can't be played again. On Easy the second guess was one of three helps, so a player who had used extra time or a clue had none left for a miss.

## Decision

**Hard: a miss sets the score back to 0, and the round goes on.** Points won after it count in full.

- A miss with nothing won costs nothing, so "Are you sure?" is asked only when there are points to lose.
- Unchanged: skipping, ending the round and running out of time are safe; an ambiguous answer costs nothing; a half-typed answer is dropped at the deadline; one locked in within the server's grace period counts.
- What a miss took is stored with the answer (`AnswerRecord.lost`, `round_answer.lost`), so the score is points won less points lost, whatever order the questions were answered in. Views send it as `feedback.lost`.
- `busted` is no longer produced. It stays readable, because finished rounds never change: they keep their 0.

**Easy: every question has one second guess after a miss.** It no longer uses the round's help, which is now extra time or a clue. The slot remembers it (`QuestionSlot.retried`, `round_answer.retried`), and the database trigger lets a miss be taken back once per question. Medium keeps one second guess a round.

## Alternatives

| Option                                     | Why not                                                              |
| ------------------------------------------ | -------------------------------------------------------------------- |
| Hard: a miss halves the score              | Built first and turned down: the player should feel a miss on Hard   |
| Hard: keep ending the round at 0           | One slip and the day's Hard is over, whatever was still to be played |
| Easy: no second guess, only the other help | Makes Easy harsher than Medium                                       |

## Consequences

- Easy and Hard scores before and after this change aren't comparable. Leagues add up Daily scores, so a week that spans the release mixes both.
- On Hard, late misses cost most, so a player can take risky guesses first by skipping the questions they know. That costs time on the clock, and is left in as a tactic.
- Migrations 0033 (columns and check) and 0034 (grant and trigger). A client older than this change plays on, but shows a Hard score without the reset until the round ends.

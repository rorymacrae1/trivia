# ADR-0020: Easy, Medium and Hard are three different games

- Status: Accepted (2026-12-22)
- Amendment 2026-12-22: the clock is 2:00 for Easy, Medium and Hard alike (Daily total 6:00). Mixed stays 1:30. The levels now differ by rules only. Rounds already started keep the length stored on them.
- Amendment 2026-12-26: the clock is 3:00 for Easy, Medium and Hard (Daily total 9:00), because 21 of 62 timed Easy and Medium rounds on staging ran out at 2:00. Mixed goes from 1:30 to 3:00 too, so every timed round is the same length. Rounds already started keep the length stored on them.
- Amendment 2026-12-27: 16 of the last 19 Hard Dailies on staging were wiped, and players didn't realise they could leave questions out. Lock in on Hard now asks "Are you sure?" when there are points to lose, says a wrong answer sets the score back to 0, and offers Skip (End round on the last question). The clock keeps running, and an answer not yet confirmed when time runs out is dropped, like a half-typed one
- Amends: ADR-0006 (one locked answer), ADR-0010 §3 (actions, grace), ADR-0011 (`round`), ADR-0018 (difficulty is no longer only the clock; its shared pool stays)
- Amended by [ADR-0055](0055-reveal-an-answer.md) (2027-01-01): a revealed answer replaces the clue on Easy, and Medium has one beside its second guess
- Amended by [ADR-0032](0032-easy-uses-easy-questions.md) (2026-12-24): §5 no longer holds for Easy
- Amended by [ADR-0035](0035-a-miss-costs-less.md) (2026-12-27): Easy has a second guess on every question, beside its one help; a miss on Hard sets the score to 0 without ending the round

## Context

Under ADR-0018 the three levels were one game on three clocks. The owner wants each to be worth playing and competing on. They chose the Hard rule. The exact Easy and Medium help rules below are a starting point and expected to be tuned.

## Decision

|                 | Easy                                          | Medium                   | Hard                        | Mixed (Unlimited) |
| --------------- | --------------------------------------------- | ------------------------ | --------------------------- | ----------------- |
| Clock (amended) | 3:00                                          | 3:00                     | 3:00                        | 3:00              |
| Help            | One a round: +30 s, a clue, or a second guess | One second guess a round | None                        | None              |
| A miss          | 0 points                                      | 0 points                 | The round scores 0 and ends | 0 points          |

1. **Second guess.** Offered after a miss (outside the Top 10, ambiguous included). The question stays open until the player guesses again or moves on; moving on keeps the help. The second guess replaces the first and is final.
2. **Extra time** adds 30 s to the clock and to the stored `duration_ms`. Not offered in Relaxed rounds.
3. **Clue:** the first letter of the #5 answer, ignoring a leading "The". A letter rather than the answer, because showing #5 would be a free 5 points.
4. **Hard is all or nothing.** The end reason is `busted` and the score is 0. Skipping, ending the round and running out of time are safe. A half-typed answer is dropped at the deadline, so only an answer the player locked in can wipe a round; one locked in within the server's grace period counts, either way. An ambiguous answer scores 0 without wiping the round.
5. **Questions stay in one shared pool** (ADR-0018), for Daily and Unlimited. A sort of the bank into levels was tried and dropped: what counts as a hard question is not agreed yet, and the owner is reviewing it.

The rules live in `packages/domain/src/round/rules.ts` and the reducer, so the browser and the server play the same game.

## Server and database

- New actions `HELP { position, kind: 'time' | 'clue' }` and `RETRY { position }`; `RoundView.help`; end reason `busted`. The clue's letter is sent only once the clue is used.
- Migration 0019 adds `round.help_kind` and `help_position`, with CHECKs that a help fits the level and that a busted round is Hard and scores 0.
- Migration 0020 lets an answered slot be cleared only for a miss, on the current question, before the help is used; makes a used help final; and lets only extra time change a duration.

## Consequences

- Hard scores will have many zeros. Its score distribution (ADR-0017) will show it; leagues still add up the three Daily scores.
- A client older than this change cannot read a `busted` or helped round. Deploy the API and web app together.
- A Hard round can draw a well-known topic and an Easy round an obscure one. The levels differ by rules and clock until question difficulty is reviewed.
- Tuning knobs, all in `rules.ts`: `HELPS`, `EXTRA_TIME_MS` (also in the 0020 trigger, so a change needs a migration) and `CLUE_RANK`.
- Not decided: paid helps. If they come, they stay out of the Daily, because leagues score from it.

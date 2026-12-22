# ADR-0020: Easy, Medium and Hard are three different games

- Status: Accepted (2026-12-22)
- Supersedes: ADR-0018. Amends: ADR-0006 (one locked answer), ADR-0007 §4a (no-repeat window), ADR-0010 §3 (actions, grace), ADR-0011 (`round`, `question`)

## Context

Under ADR-0018 the three levels were one game on three clocks. The owner wants each to be worth playing and competing on. They chose the Hard rule and a sort of the whole bank by familiarity. The exact Easy and Medium help rules below are a starting point and expected to be tuned.

## Decision

|                   | Easy                                          | Medium                   | Hard                        | Mixed (Unlimited) |
| ----------------- | --------------------------------------------- | ------------------------ | --------------------------- | ----------------- |
| Clock (unchanged) | 2:00                                          | 1:30                     | 1:00                        | 1:30              |
| Questions         | Familiar                                      | In between               | Specialist                  | Any               |
| Help              | One a round: +30 s, a clue, or a second guess | One second guess a round | None                        | None              |
| A miss            | 0 points                                      | 0 points                 | The round scores 0 and ends | 0 points          |

1. **Second guess.** Offered after a miss (outside the Top 10, ambiguous included). The question stays open until the player guesses again or moves on; moving on keeps the help. The second guess replaces the first and is final.
2. **Extra time** adds 30 s to the clock and to the stored `duration_ms`. Not offered in Relaxed rounds.
3. **Clue:** the first letter of the #5 answer, ignoring a leading "The". A letter rather than the answer, because showing #5 would be a free 5 points.
4. **Hard is all or nothing.** The end reason is `busted` and the score is 0. Skipping, ending the round and running out of time are safe. A half-typed answer is dropped at the deadline, so only an answer the player locked in can wipe a round; one locked in within the server's grace period counts, either way. An ambiguous answer scores 0 without wiping the round.
5. **Each level has its own questions.** Daily and Unlimited draw from the level's label; Mixed draws from all. A Daily round borrows from other levels only if its own cannot fill it. The no-repeat window is one number, from the smallest level: `W = min(60, floor(n / 6) − 1)`, 50 days today.
6. **The bank was re-sorted by judgement** (341 easy, 307 medium, 352 hard), on how familiar the topic is to a general UK audience. Only `difficulty` changed. Difficulty is editorial now: it can change without a new content version, and a published day keeps the questions it pinned.
7. **Schedule:** prototype days from 2026-12-23 were regenerated (ADR-0007 §4b). Days up to 2026-12-22 are unchanged.

The rules live in `packages/domain/src/round/rules.ts` and the reducer, so the browser and the server play the same game.

## Server and database

- New actions `HELP { position, kind: 'time' | 'clue' }` and `RETRY { position }`; `RoundView.help`; end reason `busted`. The clue's letter is sent only once the clue is used.
- Migration 0019 adds `round.help_kind` and `help_position`, with CHECKs that a help fits the level and that a busted round is Hard and scores 0.
- Migration 0020 lets an answered slot be cleared only for a miss, on the current question, before the help is used; makes a used help final; and lets only extra time change a duration.

## Consequences

- Hard scores will have many zeros. Its score distribution (ADR-0017) will show it; leagues still add up the three Daily scores.
- A client older than this change cannot read a `busted` or helped round. Deploy the API and web app together.
- Sorting by judgement will be wrong in places. Player hit rates should correct it once there is enough play.
- Tuning knobs, all in `rules.ts`: `HELPS`, `EXTRA_TIME_MS` (also in the 0020 trigger, so a change needs a migration) and `CLUE_RANK`.
- Not decided: paid helps. If they come, they stay out of the Daily, because leagues score from it.

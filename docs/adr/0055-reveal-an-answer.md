# ADR-0055: Reveal an answer

- Status: Accepted (2027-01-01, owner decision)
- Amends: ADR-0020 §1 and ADR-0035 (Easy's clue, Medium's help), ADR-0010 §8 (a playing round shows no answers)

## Context

Easy's clue was the first letter of the #5 answer. In 15 Easy Dailies that used it from 27 December to 1 January, 7 scored on that question and only one with the #5 answer. Medium had nothing but one second guess: 57 of 64 rounds used it, 41 of them on the first two questions. Players who can't picture what is on a list need an example more than a letter.

## Decision

1. **The reveal** shows one answer from #1 to #5 with its rank, and the player names another. Medium has one a round, beside its second guess. On Easy it replaces the clue as the other choice for the round's one help. Hard and Mixed have none.
2. **Which answer:** `revealRankOf(questionId)`, a hash, so a question always reveals the same one and a Daily is the same for everybody. Ranks are spread evenly over 1 to 5.
3. **It doesn't score.** Typing it, or something that can only mean it, is neither a miss nor an answer: the player is told it is already shown, as often as they type it. In the box when time runs out, it is dropped and the question stays unanswered. In the ranking reveal after Lock in, it is already filled in at its position.
4. **When:** on an open question, before the first guess or during the second. Not while a miss waits for "Guess again".
5. **API:** `HELP` takes `kind: 'reveal'`; `RoundView.reveal` holds the position, rank and answer, and only once it is used. A server without the field doesn't get the button. `Suggestion` has a third kind, `revealed`. `HELP` still takes `clue`, for apps opened before this.
6. **Database:** `round.reveal_position` and `reveal_rank`, apart from `help_kind` so Medium can have both. A CHECK keeps Easy to one help, and the trigger from ADR-0020 stops a second reveal.
7. **Tracking:** the weekly player report (`npm run report:players`) counts rounds that used it, how many of those questions went on to score and with how many points, next to the level's other questions. It comes from the rounds themselves, so nothing new is collected.

## Consequences

- Medium scores should rise, so scores before and after don't compare, and the verdict thresholds (`packages/domain/src/verdict.ts`) need another look once there are enough rounds.
- A reveal of #1 takes away the answer players score with most often on Medium (43 of 177).
- Changing the salt, the hash or the range changes what a question reveals. Rounds in progress keep theirs: the rank is stored.

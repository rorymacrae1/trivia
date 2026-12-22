# ADR-0025: Titles two answers share

Status: Proposed · Date: 2026-12-22 · Amends: [ADR-0002](0002-answer-matching.md) (matching) · Related: [ADR-0001](0001-question-data-schema.md) (content rules), [ADR-0010](0010-server-authoritative-rounds.md) §8 (feedback), [ADR-0020](0020-three-games-easy-medium-hard.md) (a miss on Hard)

## Context

"Top musical films" has both The Lion King (2019), #1, and The Lion King (1994), #8. A player who typed "the lion king" got "Not in the Top 10": neither answer has the plain title as a name or alias, because content-lint refuses an alias that two answers share. It scored 0, and on Hard it wiped the round, for an answer that was right.

## Decision

**1. A typed title that fits several answers is accepted, and counts as the one worth the fewest points.** "the lion king" is #1 and scores 1. Typing "the lion king 1994" still scores 8, so knowing the version pays.

- Answers that share a title are written `Title (what tells them apart)`. The shared title is the name without its closing brackets.
- The check runs after the exact tier. If one answer has exactly that name or alias, it is that answer: "Colorado River" is #5, not Colorado River (Texas), because there would be no way to type #5 otherwise.
- An answer outside the Top 10 scores 0. If the title fits one inside and one outside, the one inside counts: "play school" is Play School (UK), #2. Counting the other would refuse the answer, and wipe a Hard round.
- A typo of a shared title is accepted under the ADR-0002 guards, unless one of the answers is `fuzzy: 'off'`.
- A title that only one answer has is not affected. It still needs an alias.

**2. The player is told.** After the reveal: "Counted as The Lion King (2019). Add the year to pick the other." When the difference isn't a year: "Be more specific to pick the other." The results page says which answer counted. We don't ask "which one?" during a round: it costs time on the clock and gives away that both are on the list.

**3. Content-lint stops a shared title that wouldn't be handled** (`shared-title`, run on every bank question in CI, by `content:verify` and on approval in the review app). It looks for the same title told apart by a year or square brackets as well, such as "The Lion King 1994", and for a plain title given to one version as an alias.

**4. Storage.** `MatchResult.via` gains `shared`. `round_answer.via` accepts it (migration 0025), and the API's `ranked` feedback gains an optional `shared: true`. The browser's stored rounds keep their shape.

## Options considered

| Option                                  | Why not                                                          |
| --------------------------------------- | ---------------------------------------------------------------- |
| Count the higher-scoring one            | Rewards a vague answer as much as a precise one                  |
| Ask "which one?"                        | Stops the round, and reveals that both are answers               |
| Say "be more specific" and score 0      | The answer was right; on Easy it would also use the second guess |
| Give the plain title to one as an alias | Each case decided by hand, and the player isn't told             |

## Consequences

- No question changed, so no content version changed. In the bank of 1,000 this affects two pairs: The Lion King, and Play School.
- Finished rounds keep the score they had.
- Migration 0025 must run before the new API serves traffic, as every deploy already does.
- The check can't see two versions told apart in some other way, such as a subtitle. Those are usually different titles.

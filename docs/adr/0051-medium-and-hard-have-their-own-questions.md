# ADR-0051: Medium and Hard have their own questions in the Daily

- Status: Accepted (2026-12-30, owner decision)
- Amends: ADR-0032 §2 and §4 (Medium and Hard shared a pool), ADR-0007 §4a (no-repeat window)

## Context

ADR-0032 gave Easy its own questions and left Medium and Hard sharing the rest. From 2026-12-30 on, half of the questions scheduled for Medium were labelled hard, and 43% of those for Hard were labelled medium. The labels have since been reviewed, and there are enough of each: of the 925 questions in play, 266 are easy, 328 medium and 331 hard.

## Decision

1. **Each Daily round draws only from questions labelled with its own difficulty.**
2. **No-repeat window (ADR-0007 §4a):** one per difficulty, `min(60, floor(n / 6) − 1)` days. With this bank that is 43 days for Easy, 53 for Medium and 54 for Hard.
3. **Rested questions run out:** the ones used longest ago come back first. December used about seven hard questions a day across two rounds, so without this rule the first months would repeat some of them within days.
4. **A label with fewer than six questions** still borrows from the others, as before.
5. **Unlimited is unchanged** (ADR-0032 §3): Easy takes only easy questions, and Medium, Hard and Mixed take any.
6. **Schedule:** prototype days from 2027-01-01 were regenerated (ADR-0007 §4b). Earlier days are unchanged.

## Consequences

- The medium and hard labels now decide what a player sees too, so a wrong label is a bug.
- In the regenerated days the shortest gap between two uses of a question is 44 days in Easy, 54 in Medium and 53 in Hard.
- Hard has few music (7) and television (4) questions, and Medium few business (10) and art (12), so those categories appear less often there.
- Catching up on a day before 2027-01-01 still gives that day's original questions.
- No migration: the database doesn't tie a round's difficulty to its questions' labels.

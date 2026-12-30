# ADR-0048: Medals

Status: Proposed · Date: 2026-12-30 · Builds on: [ADR-0045](0045-achievements.md) · Related: [ADR-0027](0027-missed-questions-come-back.md), [ADR-0029](0029-play-more-and-catch-up.md)

## Context

Rory asked for medals that go on counting, in five tiers, one of them for each of the 13 categories, and approved a reviewed version on 30 December 2026.

## Decision

**1. What there is.** 13 category medals (25, 100, 250, 500 and 1,000 Top 10 answers), and three over all categories: Top 10 answers, Six for six, and Dailies. No target of these three is one that already earns an achievement, so one event never gives two rewards for the same number.

**2. What counts** is what counts for achievements: timed rounds played here. A catch-up and Unlimited count for answers and rounds, never for days.

**3. The same question counts for its category again only after 30 days**, from when it last counted. There are 28 to 111 live questions in a category and Unlimited can be set to one category, so without this a small one could be collected from memory. Counting each question only once would have put Gold out of reach everywhere. Top 10 answers has no such rule: it shows the same number as Hundred up and Thousand club.

**4. Counts are worked out, tiers are stored.** `medalsFrom` adds the counts up from the rounds each time, so nothing can be counted twice. A tier is a row in `player_achievement` with the id `medal-<medal>-<tier>`, by the same award check, so it is announced once, exported and deleted with the player, and never taken away. No migration. Ids and targets never change once released.

**5. The API** sends the tiers in `earned` and the counts in `medals`, which is optional. An app from before this skips both.

**6. On screen.** A section on `/achievements` with the tier, the count and the next target. Results still have one line: the rarest new achievement, or else the highest new medal, then how many more. The tier always has "medal" beside it, because the leagues have the same five names.

## Alternatives considered

- **A counter for each medal.** Rejected for the reason in ADR-0045: every rule change needs a backfill, and a repeated job could count twice.
- **A table of their own.** The same columns and rules as `player_achievement`, for no gain.
- **Emoji medals.** They look different on each device, and there are none for Platinum or Diamond.

## Consequences

- These reward playing a lot more than the first achievements did. There are no reminders and no countdowns for them.
- The check still reads all of a player's rounds. The most anyone has is 40. Look again when somebody has thousands.
- A medal for a new category needs an entry in `MEDALS`; until then its answers count for Top 10 answers only.

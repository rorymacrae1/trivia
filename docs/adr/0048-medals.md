# ADR-0048: Medals

Status: Proposed · Date: 2026-12-30 · Builds on: [ADR-0045](0045-achievements.md) · Related: [ADR-0027](0027-missed-questions-come-back.md), [ADR-0029](0029-play-more-and-catch-up.md)

## Context

Rory asked for medals that go on counting, in five tiers, one of them for each of the 13 categories, and approved a reviewed version on 30 December 2026.

## Decision

**1. What there is.** 17 in all: 13 category medals (25, 100, 250, 500 and 1,000 Top 10 answers), three over all categories: Top 10 answers, Six for six, and Dailies, and League wins (§7). No target of these four is one that already earns an achievement, so one event never gives two rewards for the same number.

**2. What counts** is what counts for achievements: timed rounds played here. A catch-up and Unlimited count for answers and rounds, never for days.

**3. The same question counts for its category again only after 30 days**, from when it last counted. There are 28 to 111 live questions in a category and Unlimited can be set to one category, so without this a small one could be collected from memory. Counting each question only once would have put Gold out of reach everywhere. Top 10 answers has no such rule: it shows the same number as Hundred up and Thousand club.

**4. Counts are worked out, tiers are stored.** `medalsFrom` adds the counts up from the rounds each time, so nothing can be counted twice. A tier is a row in `player_achievement` with the id `medal-<medal>-<tier>`, by the same award check, so it is announced once, exported and deleted with the player, and never taken away. Ids and targets never change once released.

**5. The API** sends the tiers in `earned` and the counts in `medals`, which is optional. An app from before this skips both.

**6. On screen.** A section on `/achievements` with the tier, the count and the next target. Results still have one line: the rarest new achievement, or else the highest new medal, then how many more. The tier always has "medal" beside it, because the leagues have the same five names.

**7. The main league.** Five achievements (The challenger, League legend, Rising star, Comeback, Tengle champion) and a medal, League wins (2, 5, 10, 20, 40).

- They read a player's final weeks. `league.settle` runs the award check for a league as soon as its results are saved.
- A win is first place with points in a league of three or more, the smallest that moves anyone.
- A week held for review counts for nothing until a person clears it, and an upheld one never does. Either also breaks a run of rises.
- Weeks the player didn't play aren't there, so they don't break a run.
- Leaving the leagues deletes a player's places, so each win is also written to `league_win` with the result, and kept. The migration adds wins from weeks already settled.
- Private leagues don't count: they are never settled, and two friends could make one to win.

**8. Shown in private leagues, by choice.** A player with an account can show up to three of their medals beside their name in all their private leagues (Settings). None until they choose, and never in the main league, which strangers see.

- The choice is one row in `player_shown_medals`, replaced whole by `PUT /api/v1/me/medals/shown`. Only a medal they have can be chosen.
- The tier isn't stored with it: a table shows the highest one earned when it is read.
- `PrivateLeagueStanding` is the only place `medals` can be sent about another player. `LeagueRecordStanding`, for the main league, has no such field.

## Alternatives considered

- **A counter for each medal.** Rejected for the reason in ADR-0045: every rule change needs a backfill, and a repeated job could count twice.
- **A table of their own.** The same columns and rules as `player_achievement`, for no gain.
- **Emoji medals.** They look different on each device, and there are none for Platinum or Diamond.

## Consequences

- These reward playing a lot more than the first achievements did. There are no reminders and no countdowns for them.
- The check still reads all of a player's rounds. The most anyone has is 40. Look again when somebody has thousands.
- A medal for a new category needs an entry in `MEDALS`; until then its answers count for Top 10 answers only.

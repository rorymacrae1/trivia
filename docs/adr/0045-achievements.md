# ADR-0045: Achievements

Status: Proposed · Date: 2026-12-30 · Implements: [PRD](../../PRD.md) §5.3 · Related: [ADR-0010](0010-server-authoritative-rounds.md) §5, [ADR-0015](0015-background-jobs.md), [ADR-0035](0035-a-miss-costs-less.md), [ADR-0044](0044-streaks-cover-one-missed-day.md)

## Context

Rory approved a scope of 20 achievements on 30 December 2026. Children are likely to play, so an achievement must never push someone to keep playing. Rounds are already kept on the server, question by question, so everything an achievement needs is there.

## Decision

**1. The rules are pure code.** `packages/domain/src/achievements.ts` holds the list, the words and the rules. `earnedAchievements` goes through a player's rounds in the order they finished and returns what they earned and when. The same rounds always give the same answer.

**2. What counts.** Timed rounds played here. A Daily on its day counts for everything. A catch-up and Unlimited count for answers and rounds, never for days or streaks. Relaxed and imported rounds count for nothing: one has no clock, and the other's answers came from the browser.

**3. One award check.** It reads the player's finished rounds and inserts what is missing. It runs in two places: the job `achievements.award`, queued in the finishing transaction, and `GET /api/v1/me/achievements`, so results never wait for the job. Inserts skip rows already there, so running it twice, or twice at once, changes nothing.

**4. One table.** `player_achievement` has one row for each player and achievement: `earned_at`, when the round that earned it finished, and `seen_at`, when it was first shown on any device. The API can add rows and set `seen_at`. It can't change or delete them. They go with the player, and are in the data export.

**5. Fixed ids and thresholds.** An id is stored, so it never changes or gets a new meaning. The thresholds don't follow the verdicts, and All-rounder uses the 13 categories at launch.

**6. No pressure.** Nothing is taken away or runs out. The API gives progress for totals only, so no screen can count down to a streak. Reminders never mention achievements. There is nothing for sharing, inviting, signing in or paying, and no points or league advantage.

**7. Past play.** A weekly job, `achievements.award_past`, runs the award check for everyone with a finished round. Its first run after the switch-on awards past play, also for players who don't come back. Later runs pick up any achievement added since, so no script is needed.

**8. Off by default.** `ACHIEVEMENTS_ENABLED` turns on the job, both routes and `achievements` in `GET /api/v1/features`. Turning it off hides them and keeps what players earned. Browser-only play has none. `render.yaml` turns it on.

**9. On screen.** The results page has one line under the verdict once the score has finished building up. It names the rarest new achievement and links to the rest. Today's Daily summary shows the same line to a player who skipped the results. There is no pop-up or sound, and each achievement is announced once, on whichever device comes first. The first visit after release gets one message for all past play instead. Stats shows how many and the latest three, with the latest medal. Home and Settings (under Account, where the player's name in the header leads) show the latest two and the latest medal once there is something to show; until then they say nothing. Each links to its own place on `/achievements`, and seeing one there doesn't count as announcing it. `/achievements` lists them all and says that Relaxed rounds don't count. The FAQs, How to play, the privacy notice and the delete warning mention achievements only while they are on.

**10. Icons.** Each has one, in ten coloured strands once earned and a grey outline before ([the brief](../design/achievement-icons.md)). They are decoration, always beside the name.

**11. Measuring.** Two anonymous totals, announced and opened ([ADR-0034](0034-usage-counts.md)). The weekly player report also gives the share of players holding each achievement.

## Alternatives considered

- **Award inside the finishing transaction.** Rejected: a mistake in a rule could fail a round.
- **Counters kept for each player.** Faster to check, but every rule change needs a backfill, and counters drift. Reading the rounds is one query for a player, and few have more than a few hundred.
- **Work everything out on read, with no table.** Rejected: a later rule change could take something away, and there would be nowhere to keep `seen_at`.

## Consequences

- A new achievement needs code and no migration, and players who already qualify get it at their next round or visit, or within a week.
- A client skips ids it doesn't know, so the API can be released first.
- The check reads all of a player's rounds each time. If a player ever has thousands, limit it to those with something left to earn.

## Amendment 2026-12-30: 12 more

Rory asked for more achievements and medals and approved a reviewed version of the list. This is its first part.

- **Added:** Thousand club; Perfect ten, Unstoppable, Consistent genius and Redemption; streaks of 14, 60, 100 and 365 days; and, in a new group "Going the distance", 100, 500 and 1,000 rounds.
- **A run of rounds** (Unstoppable, Consistent genius) is six for six in consecutive timed rounds of any kind. A Relaxed or imported round neither adds to it nor breaks it. No progress is shown, as for streaks.
- **Rounds are counted only with a scoring answer**, so opening rounds and leaving them earns nothing. These three reward playing a lot, which the first 20 avoided. Rory accepted that; there are still no reminders and no countdowns.
- **Perfect ten** is worded by its answers, because scores are shown without the maximum. Nobody had done it in the first 263 timed rounds, where the best score was 50.
- **For the main league:** five more, described with the medals in [ADR-0048](0048-medals.md) §7.
- **Left out:** a round under 20 seconds (only scripts had managed it, and it rewards what ADR-0024 looks for), and a second All-rounder. Achievements for friends wait until there are friends.
- **Streaks are added up once for each check**, not after every day, which took a quarter of a second for a year of Dailies. The day that reached one is then searched for.

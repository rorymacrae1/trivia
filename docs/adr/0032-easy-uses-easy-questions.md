# ADR-0032: Easy uses easy questions

- Status: Accepted (2026-12-24, owner decision)
- Amended by [ADR-0051](0051-medium-and-hard-have-their-own-questions.md) (2026-12-30): §2 no longer holds, and §4 has one window per difficulty
- Amends: ADR-0018 §1 to §3 (one shared pool), ADR-0020 §5, ADR-0007 §4a (no-repeat window)

## Context

ADR-0018 put every question in one pool because the labels were unreliable: 932 of 1,000 questions said easy. A reviewer has since relabelled the bank, and the new questions were labelled by who could name an answer. Of the 830 questions in play, 192 are easy, 269 medium and 369 hard. Under one shared pool an Easy round was mostly made of questions that children and casual players can't answer. The owner wants the app to work for them.

## Decision

1. **Easy draws only from questions labelled `easy`**, in the Daily and in Unlimited, in the browser and on the server.
2. **Daily Medium and Hard share all the other questions.** They don't take easy ones, because Easy needs every one of them to avoid repeats.
3. **Unlimited Medium, Hard and Mixed still draw from every question.** Nothing there runs out, so nothing is reserved.
4. **No-repeat window (ADR-0007 §4a):** one per pool, `min(60, floor(n / 6) − 1)` days for Easy and `min(60, floor(n / 12) − 1)` for the rest. With this bank that is 31 and 52 days.
5. **A short pool:** a Daily round repeats a resting question of its own before it borrows from the other pool. An Unlimited Easy round never borrows: with fewer than six easy questions in the chosen categories, the setup screen asks for another category or difficulty.
6. **Schedule:** prototype days from 2026-12-25 were regenerated (ADR-0007 §4b). Earlier days are unchanged.

## Consequences

- The easy label now decides what a player sees, so a wrong label is a bug.
- An easy question comes back in the Daily after 32 days or more.
- Easy questions are uneven across categories: history has three and television four, so neither can fill an Unlimited Easy round alone. New easy questions should go there first.
- Medium and Hard still share a pool. What separates them is open.
- The rule is `dailyPoolOf` (Daily) and `unlimitedPool` (Unlimited) in `packages/domain`. No migration: the database never required a difficulty to match since migration 0016.

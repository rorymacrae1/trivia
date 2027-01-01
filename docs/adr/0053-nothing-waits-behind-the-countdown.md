# ADR-0053: Nothing waits behind the countdown

Status: Proposed · Date: 2027-01-01 · Amends: [ADR-0024](0024-bot-protection.md) §2 · Related: [ADR-0052](0052-the-clock-waits-for-the-questions.md)

## Context

Players reported that the 3-2-1 stays on "1", sometimes for so long that they think the app has broken. The server answers in well under a second. The app did its slow work only after the count, one step after another, behind a "1" that no longer moved:

1. **The bot check.** A new player's first `POST /rounds` was refused by design, and only then did the browser download Cloudflare's script and run the check. In three live starts this took 2.6, 5.2 and 6.8 seconds.
2. **The category list.** Every mode fetched it, though only Unlimited uses it. Each lost try cost up to 10 seconds. If every try failed, the error was never caught, and the "1" stayed for good.
3. **Silent retries.** Creating the round tries four times with a 6 second limit each, and the screen said nothing.

## Decision

- **The bot check runs while the player reads the rules.** `GET /features` carries the public Turnstile key as `botCheckKey`. The round intro runs the check for a player the server doesn't know yet, and the token goes out with the first `POST /rounds`. A token older than 4 minutes is replaced, as Cloudflare's last 5. The refusal (403 `bot_check_required`) stays as the fallback, so the server guards as much as before.
- **Only Unlimited asks for the categories**, and it does so on the intro.
- **The "1" never stands still.** If the round isn't there 0.3 seconds after the count, the screen changes to "Getting your questions…" with the loading mark. After 4 seconds it says that it is slow and that no game time is lost.
- **Every failure leads back to Start with a message.**
- **While Cloudflare shows a box to tick, the screen asks for the tick**, not for patience.
- **Leaving while the check runs creates nothing.** If a start fails after the server did create the Daily, the intro offers to resume it instead of a fresh start.
- **The round is still created after the count.** Creating it earlier would hide more of the wait, but "Not now" would then use up a Daily.

## Consequences

- A new player who opens a round's intro and leaves has contacted Cloudflare without playing. Players with a session still never do.
- A player who starts before the check is done still waits for it, on a screen that says so.
- On a dead connection, creating the round still takes about 25 seconds to give up. The player can't back out during it, because the server may already have created their Daily.

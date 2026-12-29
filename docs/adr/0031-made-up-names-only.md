# ADR-0031: Player names are made up, never typed

Status: Accepted, amended by [ADR-0041](0041-players-can-type-a-name.md) (signed-in players can type a name) · Date: 2026-12-24 · Implements: [PRD](../../PRD.md) §18 "Guest profiles" · Amends: [ADR-0009](0009-guest-identity-and-sessions.md) §1, [ADR-0019](0019-sign-in-and-weekly-leagues.md) §7

## Context

League boards show names to strangers. While players could type one, that needed a blocklist, reserved words, a way to report names and somebody to act on reports, and players could publish their real name.

## Decision

- The server makes up every name: adjective + noun + 2–4 digits, as for guests today.
- `POST /api/v1/me/name` swaps it for another. The server picks; the request carries no name. It needs a session, never creates a player, and shares the profile limit (`RATE_LIMIT_PROFILE_UPDATE_PER_HOUR`, 20).
- `PATCH /api/v1/me/profile` keeps the avatar only and answers 400 to a `username`.
- The account dialog and the Join card show the name with **Shuffle name**. Each shuffle is saved at once and the old name is released.
- An open league board reloads when the player's name changes.
- Migration `0029_generated_names` replaces every name that isn't in the made-up form. The old names are not kept.

## Considered

- **Offer a few names, then save the chosen one.** Kinder to a player who liked the last one, but the server must then remember or sign what it offered. Can be added later.
- **Keep typed names with moderation.** Needs reporting and someone to review before launch.

## Consequences

- `usernamePolicy.ts`, the name field and the report-a-name task go away.
- About 7 million names. A clash draws again.
- A web app cached from before this can still show the name field; saving there is refused.

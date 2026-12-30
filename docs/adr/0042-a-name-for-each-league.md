# ADR-0042: A name for the main league and another for private leagues

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0041](0041-players-can-type-a-name.md), [ADR-0040](0040-private-leagues.md)

## Context

Everyone in a private league now plays in the main league too (ADR-0040). Friends want to recognise each other, but strangers shouldn't see that name. Rory asked for a name in each: "I might want a scrambled name for the main league but a private name for the private leagues".

## Decision

1. **Two names.** `player_profile.username` is shown in the main league and the player's own header. `private_name` is shown in all their private leagues. Null means the same as `username`.
2. **They change apart.** `POST` and `PUT /api/v1/me/name` take `league: 'main' | 'private'`, `main` when left out. The first change of the main name keeps the old one as the private name, so scrambling one never loses the other.
3. **The rules of ADR-0041 hold for both**: what fits, what it may say, reports, and made-up names only after three reports.
4. **A name belongs to one player, whichever league it is for.** Otherwise somebody could pass for a friend by taking their private name.
5. **A report** counts only on a board the reporter shares. It replaces the name wherever its owner uses it.
6. Both can be changed in Settings and before accepting an invite.

## Considered

- **A name for each private league.** More choice, but up to 11 names to look after. Can be added later.
- **Names unique within a league only.** Friendlier to common names, but the check would have to run again on every join.

## Consequences

- "That name is taken" can be about a name in a private league the player can't see. It doesn't say whose or where.
- The site can be newer than the API for a few minutes, so `privateName` is optional in `/me`, and without it only the old single name is offered.

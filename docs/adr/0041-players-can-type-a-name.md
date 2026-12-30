# ADR-0041: Signed-in players can type a name, and a report removes it at once

Status: Proposed, amended by [ADR-0042](0042-a-name-for-each-league.md) (a separate name for private leagues) · Date: 2026-12-29 · Amends: [ADR-0031](0031-made-up-names-only.md)

## Context

ADR-0031 made every name up because typed names needed a blocklist, a way to report names and somebody to act on reports, and because players could publish their real name. The owner now wants players to choose their names. Children are likely to play, so assume they read these names and type them. The ICO's Children's Code asks for high privacy by default. Whether a name on a league board counts as user content under the Online Safety Act is open.

## Decision

1. **Made-up stays the default.** Everyone starts with one, and Shuffle goes back to one at any time.
2. **Signed-in players only.** Only they appear in leagues, so a guest's name is seen by nobody.
3. **What fits** (`PlayerName` in contracts): 3 to 16 plain letters and digits, starting with a letter, 3 digits at most. That leaves no room for a full name with a space, a link, an email address, a phone number or a birth year, or for letters from other alphabets that look the same.
4. **What it says** (`modules/identity/namePolicy.ts`, server only): refuses swearing, slurs, sexual, violent and drug words, chat apps and "add me", and names that sound like us, also when stretched or disguised (`fuuuck`, `sh1t`). When in doubt it refuses. The answer never says which word.
5. **A report needs nobody to act on it.** "Report a name" under the board lists the typed names in the player's own league. A report replaces the name with a made-up one at once and that player can't take it again. After 3 reported names in 90 days they keep to made-up ones. A player can report 3 names a day.
6. **Who reported it is not kept.** `name_report` holds the player, the name and when.
7. The form asks players not to use their full name, age or school.

## Considered

- **Several reports before a name goes.** Harder to misuse, but a league has 30 players and most won't report, so a bad name would stay up until a person looked.
- **A person approves each name.** Safest, but needs someone every day.
- **A profanity package.** None covers contact details and names that sound like us, and all need extra UK words and exceptions. The list is short enough to own.

## Consequences

- One player can take away another's harmless name. They can pick a different one.
- No list catches everything, and nothing can tell a first name from any other word. The report button is the backstop.
- The report limit is in memory, so it starts again when the server restarts.
- Any new place that shows other players' names needs the report button too.

# ADR-0040: Private leagues

Status: Proposed · Date: 2026-12-29 · Builds on: [ADR-0019](0019-sign-in-and-weekly-leagues.md), [ADR-0031](0031-made-up-names-only.md), [ADR-0037](0037-league-views.md)

> **Amendment 2026-12-30 ([ADR-0046](0046-weekly-leagues-and-levels-on-every-view.md)).** The season is a week, shown as Weekly, and every view has Easy, Medium and Hard.

## Context

Players want to compete with people they know. The main league puts them with strangers and moves them between Bronze and Diamond. Children are likely to play, so a private league must not become a way for strangers to find or talk to them.

## Decision

### The league

- One table of up to 30 players. No tiers, nobody moves up or down, and no separate Easy, Medium and Hard boards.
- The views of ADR-0037: Today, This season (the calendar month), All time and Average per day. Points are Daily points **from the day each player joined**, read from `daily_progress`. A season a review upheld (ADR-0024 §3) adds nothing.
- A player can be in 10 at once, with or without the main league (but see the amendment of 2026-12-30). They need an account, as there.

### Getting in and out

- **By invite only.** No list, search or suggestion of private leagues exists. An invite says the league's name and how many play, and names nobody.
- The code has 8 characters from 25 (about 150 billion), without vowels, so it never spells a word. Links carry it after the `#`, and the API takes it in the body, so it reaches no server log, visit count or error report.
- **Only the organiser sees the code.** They can replace it, which stops the old one, and remove a player, which replaces it too.
- Anyone can leave at any time. The organiser is whoever has been in the league longest. It is worked out, not stored, so it passes on when they leave or delete their account. The last player out deletes the league; a daily job deletes one emptied by deleted accounts.

### What players see of each other

- Name, points and days played, as in the main league. No player id is sent; the organiser removes by an id of the place in that league.
- No chat, messages or reactions. A league's name is made up by the server unless its organiser types one (see Amendment below).

## Considered

- **Names typed by the organiser.** Needs a filter and a way to report them, and falls closer to user content under the Online Safety Act. Can be added later if players' own names bring those.
- **Every member can invite.** Easier to grow, but then nobody decides who comes in.
- **Counting the whole month for someone who joins late.** Kinder to them, but it shows the others days from before they agreed to share. Today and Average per day give them something to lead.

## Consequences

- Migrations `0038` and `0039` add `private_league` and `private_league_member`.
- A guest with an invite signs in first. The code waits in their browser and opens again from the league page.
- An invite posted in public lets strangers in until the organiser replaces it.

## Amendment (2026-12-29): organisers can type a league name

Rory chose this on a decision card, against the earlier children's-rules advice to avoid typed league names. A league name is now letters, digits and single spaces, 3 to 24 characters, and passes the same `isNameDisallowed` check as a typed player name (ADR-0041). The organiser types it at start and when renaming; a blank name at start still gives a made-up one. Any member can press "Report league name", which gives the league a made-up name at once, rate limited with the other name reports. The league name is shown to members only and never in an address. Routes: `POST /api/v1/private-leagues` (optional `name`), `POST /:leagueId/name` (required `name`), `POST /:leagueId/report-name`.

## Amendment 2026-12-29: opened signed out

An invite can open in a browser that doesn't have the player's sign-in: iPhones don't open links in the Home Screen app, and some apps open them in a browser of their own. The sign-in page for an invite therefore also shows its code, to enter under Private leagues wherever the player is signed in.

## Amendment 2026-12-30: accepting an invite joins the main league too

Rory asked for this, so that players who arrive by invite also play everyone else. Pressing Join on an invite, or after typing its code, joins the main league in the same transaction. Strangers there see the player's name, points and days played, so the invite page says so before Join is pressed. Either league can be left without the other, and using the invite again while still in the private league doesn't undo leaving the main one.

Later the same day Rory asked for everyone else too: starting a private league now joins the main one, and migration `0044_private_players_join_main` adds the players who were only in a private league, from the day it runs. Players show a different name in each (ADR-0042), so for those players a name they had typed stays in their private leagues and strangers see a made-up one. Someone who starts or joins another private league after leaving the main league joins it again; the pages say so.

# ADR-0036: "Beat my score" links carry the score themselves

Status: Proposed · Date: 2026-12-27 · Related: [ADR-0010](0010-server-authoritative-rounds.md) (server scores), [ADR-0029](0029-play-more-and-catch-up.md) (catch-up), [ADR-0034](0034-usage-counts.md) (usage totals)

## Context

A player could share a score, but the link only opened Home. A friend had nothing to play against. Every Daily gives everyone the same questions, so two scores on one Daily can be compared fairly. Unlimited rounds can't: each draws its own questions.

## Decision

**1. The link is the challenge.** `/beat/2026-12-27/e34m21h0`: the Daily's date, then the sender's score for each level they played. Nothing is stored on the server, and the link holds no name, player id, question or answer.

**2. Where it is sent from.** "Challenge a friend" is on a Daily or catch-up round's results (that level) and on the Daily summary (every level played). It is hidden for a total of 0, and once the Daily can no longer be played.

**3. What the friend sees.** The score to beat, a button to the first level they haven't played, and both scores side by side. The comparison only counts levels both have finished. After the 3 days of catch-up the page says the challenge has closed and offers today's Daily.

**4. Remembering it.** The last challenge opened with something left to play is kept in the browser (`t10:v1:challenge`), so the round's intro, results and summary can show it. The server never receives it.

**5. Counting.** Visits that start on `/beat/` are `new_challenge` or `returning_challenge`, and a sent link is `score_shared` `challenge` (ADR-0034). Page-view and error reports drop the date and scores from the address.

## Options considered

| Option | Why not |
| --- | --- |
| A challenge saved on the server, with a short id | Scores couldn't be faked and the sender could see who beat them, but it needs a table, an endpoint, deletion rules and privacy wording. Worth it if players use the links |
| Put the challenge in "Share result" | One button fewer, but the score grid is for showing off to a group, and it says nothing about playing the same questions |

## Consequences

- Anyone can edit the numbers in a link. No points, league place or streak depends on them.
- The sender isn't told how the friend did, unless the friend sends a challenge back.
- Every challenge link previews with the same picture in a chat: the scores are in the message, not the picture.
- Links live on in chats, so the format may be added to but not changed.

## Amendment 2026-12-29: opened signed out

A link can open in a browser that doesn't have the player's sign-in: iPhones don't open links in the Home Screen app, and some apps open them in a browser of their own. A round played there as a guest isn't added to an existing account (ADR-0019 §2). So while there is something left to play, the page offers a signed-out player sign-in first. Signing in returns to `/beat?signin=…`, which goes on to the challenge this browser remembers (§4), or Home; the server still never receives the challenge.

## Amendment 2026-12-30: points in the link

[ADR-0043](0043-one-share-button-and-the-scorecard.md) adds an optional last part, the points for each question, and a picture for chats drawn from it. It replaces "Challenge a friend" on results and the summary; the button stays on the challenge page itself. Links without the points still work.

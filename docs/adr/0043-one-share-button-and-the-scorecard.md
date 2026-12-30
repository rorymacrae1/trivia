# ADR-0043: One Share button, and a Scorecard that opens the challenge

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0036](0036-beat-my-score-links.md)

## Context

Results had up to three share buttons: the text, the image and the challenge. Rory picked a new look, the Scorecard (a white card with a tile for each question, and coloured squares in the text), and asked for one Share button and for a friend to be able to tap the image and land in the challenge.

A picture file can't hold a link. Sending a picture and a link together isn't dependable either: on iPhones the link or the picture is dropped ([WebKit 251500](https://bugs.webkit.org/show_bug.cgi?id=251500)). What chats do support is a picture that belongs to a link.

## Decision

**1. One button.** Share opens a choice of Image or Text, with a preview. Image sends the challenge link. Text ends with the same link. "Save image" gives the tall card as a file, for places that don't show links. Once a Daily can't be played, for a score of 0 and for Unlimited there is no challenge, so Image sends the file and Text links to the site.

**2. The link has a picture.** `/beat/2026-12-08/e23m27h15/4108t0t069207x07t500` adds the points for each question: a digit, `t` for 10, `x07` for a miss that cost 7. `apps/web/middleware.ts` puts the picture's address in that page's Open Graph tags. The API draws it: `GET /api/v1/scorecards/:date/:scores/:points.png`, 1200 × 630, the shape chats show large. The middleware imports nothing: Vercel doesn't bundle it, and on 30 December 2026 an import of `@t10/domain` crashed it as it loaded, so every page answered 500. It has its own short copy of the address rules, and a test holds that to `parseScorecard`.

**3. One drawing.** `drawScorecard` in `@t10/domain` returns rectangles and words. The app paints them on a canvas, the API turns them into an SVG and then a PNG, so the preview is what the friend sees.

**4. Nothing new is kept.** The picture is made from the address alone: no session, no player, no table. An address the app wouldn't have written is a 404, and each caller has a limit (`RATE_LIMIT_SCORECARD_PER_MINUTE`). The API's request log now sees the scores in these addresses, with no player beside them.

**5. New dependency:** `@resvg/resvg-js` in the API, to turn SVG into PNG. Prebuilt, no install script. The fonts are cut-down copies of Rubik (OFL).

## Options considered

| Option                                             | Why not                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Send the picture file with the link as its caption | Dropped on iPhones, and tapping the picture only makes it bigger                                  |
| Draw it in a Vercel function                       | `/api` on our hosts already goes to the API, and the API is bundled and tested in this repository |
| Upload the picture the phone drew                  | Needs storage, deletion rules and checks on what is uploaded                                      |

## Consequences

- The placing and the streak are on the tall card and in the text, not on the picture in the link: they aren't in the address.
- Whether a chat shows the picture is up to the chat and its settings. Without it the friend still gets a link that works.
- The API must be deployed before, or with, the site. Until it is, the link works but has no picture.

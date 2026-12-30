# ADR-0024: Bot protection

Status: Proposed · Date: 2026-12-22 · Implements: [ADR-0009](0009-guest-identity-and-sessions.md) §4 (bot check left open) · Related: [ADR-0016](0016-staging-on-render-and-vercel.md) (hosting), [ADR-0019](0019-sign-in-and-weekly-leagues.md) (leagues), [ADR-0023](0023-error-tracking-alerts-and-privacy-notice.md) (alerts, privacy notice)

> **Amendment 2026-12-27 ([ADR-0037](0037-league-views.md)).** Leagues run by calendar month. Read "week" in §3 as "season". Since 2026-12-30 ([ADR-0046](0046-weekly-leagues-and-levels-on-every-view.md)) they run by week again.

## Context

Rate limits were the only defence, and they had a hole. The API has a public address of its own on Render. A script that called it directly skipped Vercel's firewall, and could send any `X-Forwarded-For`, so the per-IP limits counted an address the caller made up. Creating guests was free, and a league score was final whatever produced it.

## Decision

### 1. Only the site can call the API

- Vercel adds a secret header, `x-origin-secret`, to each request it forwards (`apps/web/vercel.json`). The API refuses anything without it: 403 `direct_access`, before the rate limits.
- `/healthz` and `/readyz` stay open for Render and the uptime check. They say nothing worth hiding.
- `X-Forwarded-For` can now be trusted, because Vercel overwrites it.
- The rule is written as a `routes` entry, because Vercel's `rewrites` can't set a request header from an environment variable. It is the form [Vercel documents](https://vercel.com/docs/routing/rewrites).
- Off unless `ORIGIN_SECRET` is set. **Set it in Vercel first**, then on Render. The API logs a warning at boot in production without it.

### 2. A bot check before a guest is created and before sign-in

- **Cloudflare Turnstile.** Free, invisible for most people, and it doesn't use the visitor for advertising. It works without moving the site to Cloudflare.
- It runs only when it is needed. The server refuses with 403 `bot_check_required` and the site key; the browser runs the check and sends the same request again. A player who already has a session never downloads it. The key comes from the server, so turning the check on or off needs no new build of the site.
- A refusal without a token doesn't use up the hourly limit. An attempt with a token does.
- **If Cloudflare is down, or our keys are wrong, players are let in** and we get an alert. An outage there must not close the game; the rate limits still hold.
- We don't send Cloudflare the player's IP address from the server. Their browser contacts Cloudflare itself, so the privacy notice names it.
- Off unless `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set.

### 3. League weeks that need a look are held

A week is held when any of these is true. The numbers are estimates (`packages/domain/src/leagueReview.ts`), to be tuned on real weeks.

| Reason         | Rule                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `fast_answers` | Four or more of the six answers in one Daily round scored and came less than 1 second plus 40 ms a letter after the one before                |
| `near_perfect` | 170 or more of 180 in one day                                                                                                                 |
| `sudden_jump`  | At least 40 of 60 a round over nine rounds or more, and twice the player's own average over the 60 days before (at least fifteen rounds then) |

- **Nobody is punished automatically.** A strong player can meet these honestly. A held player keeps their place and points but doesn't move league, and the next player moves up in their stead.
- The player is told, on the League page, that last week's score is being checked. Nothing shows during the week, so a script can't use the board to learn the rules.
- We get one email for each settling pass that holds someone, with a count and no player details. `npm run leagues:review` lists them and records the decision ([docs/bots.md](../bots.md)).
- **Clear** gives the move up that the place had earned. **Uphold** leaves the player where they are. The player who moved up in their stead keeps it either way.
- The reasons are part of the player's data export, like the rest of `league_member`.

## Rejected

- **Vercel's own bot check (BotID).** It ties the API to Vercel, and the API is meant to be able to move.
- **Checking every answer.** It would slow each answer, and a held score costs a cheat as much.
- **Automatic bans.** A wrong one costs an honest player their league, and there is nobody to appeal to at night.

## Consequences

- One more company receives data about players, named in the privacy notice.
- The site's CSP allows scripts and frames from `challenges.cloudflare.com`.
- A player whose ad blocker stops the check can't start, and is told why.
- Each new guest's first request is refused once by design, so 403s on `POST /rounds` are normal.

**What this doesn't stop:**

- Someone can still learn the Daily's answers as a guest, then play it signed in, or look the answers up at a natural pace. **Leagues must not carry prizes.**
- A paid service can pass the bot check, at a small cost for each guest.
- Google and Apple callbacks aren't checked, only the step before them. Skipping that step still takes a real Google or Apple account.
- If a held week is cleared after the next week has been settled, and the player changed league in it, the earlier move up is not added.

## Sources (read 2026-12-22)

- Cloudflare: [server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [CSP](https://developers.cloudflare.com/turnstile/reference/content-security-policy/), [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
- Vercel: [rewrites](https://vercel.com/docs/routing/rewrites), [request headers](https://vercel.com/docs/headers/request-headers)

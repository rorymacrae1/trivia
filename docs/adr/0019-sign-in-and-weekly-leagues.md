# ADR-0019: Google sign-in and weekly leagues

Status: Proposed · Date: 2026-12-21 · Implements: [PRD](../../PRD.md) §4.2, §6 (FR-017) · Builds on: [ADR-0009](0009-guest-identity-and-sessions.md) §5 (registration design), [ADR-0010](0010-server-authoritative-rounds.md) §5 (finalisation), [ADR-0015](0015-background-jobs.md) (jobs) · Related: [ADR-0012](0012-scale-and-capacity.md) §7, [ADR-0017](0017-daily-score-distribution.md) (named boards left to a separate ADR)

## Context

Every player is a guest tied to one browser. A league board in the style of Duolingo needs a lasting identity, names other players may see, and a score worth comparing. ADR-0009 already chose the providers (email magic link, Apple, Google) and the shape of the link; it left open which comes first and how a replayed Daily is kept off a board.

## Decision

### 1. Week and points

- A week is Monday to Sunday in London dates and is named by its Monday. It ends at London midnight, in both GMT and BST.
- Points are the player's Daily scores: up to 180 a day, 1,260 a week. Unlimited, Relaxed and imported rounds never count.

| Points from       | Fair                                                   | Rewards                       | Chosen  |
| ----------------- | ------------------------------------------------------ | ----------------------------- | ------- |
| **Daily only**    | Same questions, one attempt each, server-timed         | Turning up and knowing things | **Yes** |
| Daily + Unlimited | Unlimited can be repeated all day, and questions recur | Time spent                    | No      |
| Unlimited only    | As above                                               | Time spent                    | No      |

Points are not stored while a week runs. A read sums `daily_progress` for at most 30 players and seven dates by primary key, so a board can't disagree with the rounds behind it.

### 2. Sign-in: Google first

| Option                                                        | Cost                          | Needs                                             | Player data        |
| ------------------------------------------------------------- | ----------------------------- | ------------------------------------------------- | ------------------ |
| **Google, OpenID Connect on our own sessions (chosen first)** | None                          | A Google Cloud OAuth client                       | Subject id only    |
| Email magic link                                              | Free tier, then a paid sender | Our own domain and an email vendor                | Email address      |
| Sign in with Apple                                            | Apple Developer Program fee   | Membership; required once store apps offer Google | Subject id         |
| Hosted auth (Clerk, Supabase Auth)                            | Free tier, then per user      | Moving sessions to the vendor                     | Held by the vendor |

- Authorisation code flow with PKCE, `state` and `nonce`, over plain `fetch`: no new dependency, and no Google script on the page, so the CSP is unchanged. The attempt lives for 10 minutes in `__Host-t10_signin`.
- `account (provider, provider_subject)` holds the login. The email address Google sends is neither read nor stored.
- A new login registers the **current guest**: same player id, so rounds, streak and Daily attempts carry over. With no guest it creates a player.
- A login that already has a player signs in to that player. The guest that was on this browser is **not merged**; the screens say so before and after. Merging by the ADR-0009 §5 rules is later work.
- Every sign-in starts a new session and revokes the old one.
- Off until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.

### 3. Order and ties

Points, then the best single day, then whoever finished their last Daily first, then player id. No place is shared, so the promotion line is never ambiguous.

### 4. Leagues

- Five: Bronze, Silver, Gold, Platinum, Diamond. Everyone starts in Bronze.
- Up to 30 players. In a full league the top 7 go up and the bottom 5 go down; smaller leagues scale down (15 players: 3 and 2), and under 3 players nobody moves. Nobody goes up on 0 points.
- A player is placed after their **first finished Daily of the week**, in the oldest league of their tier with room. Leagues hold only people playing that week, and a week off changes nothing.

### 5. Placing and settling

- `league.place`, enqueued in the transaction that finishes a Daily, places the player a few seconds later. A fault in leagues can't fail a round.
- Placing locks the week's row, so a league never exceeds 30.
- `league.settle` runs hourly. It settles a week from 10 minutes after it ends: a Daily started at 23:59 has under 4 minutes of clock, rests and grace, then the sweeper. Each league settles in its own transaction (points, rank and outcome on the member row; the tier on the player), and a repeat finds nothing to do.
- A tier depends on last week's result, so a Daily finished between midnight and settling waits for its place until settling is done, normally at 01:00.

### 6. Who takes part, and what is shown

- Registered players who press **Join**, after seeing the name others will see. Guests can't join.
- Others see username, points and days played. No player id or player code leaves the server.
- Only Dailies from the day of joining count, so nobody can pick the best of several guests' weeks.
- **Leave leagues** deletes the player's league rows. Export and deletion cover every table here (ADR-0009 §7).
- Off until `LEAGUES_ENABLED=true`, which also requires sign-in to be configured.

## Consequences

- **Known limitation, still open (ADR-0009 §4).** Someone can play the Daily as a throwaway guest, learn the answers, then play it signed in. Requiring an account makes a repeat offender one identifiable player; it does not stop this. Leagues must carry no prizes until it is dealt with, for example by flagging scores far above a player's own history.
- Guests can still play everything. Losing the browser loses the guest, as before.
- With few players, leagues are small and mostly stay in Bronze.
- **One-way door:** `account` keyed by provider and subject. **Two-way doors:** league size, places that move, tiers, settling time.

## Before opening leagues to the public

- Legal review: names shown to strangers, and children (the ICO Children's code applies to services children are likely to use).
- A way to report a username, and wider blocklists than `usernamePolicy.ts`.

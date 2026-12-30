# ADR-0019: Google sign-in and weekly leagues

Status: Proposed · Date: 2026-12-21 · Implements: [PRD](../../PRD.md) §4.2, §6 (FR-017) · Builds on: [ADR-0009](0009-guest-identity-and-sessions.md) §5 (registration design), [ADR-0010](0010-server-authoritative-rounds.md) §5 (finalisation), [ADR-0015](0015-background-jobs.md) (jobs) · Related: [ADR-0012](0012-scale-and-capacity.md) §7, [ADR-0017](0017-daily-score-distribution.md) (named boards left to a separate ADR)

> **Amendment 2026-12-24 ([ADR-0031](0031-made-up-names-only.md)).** Names are made up by the server and can be shuffled, not typed. This replaces the editable name in §7.

> **Amendment 2026-12-22 (§7).** Sign-in has entry points in the header and after a Daily, and can return to `/` and `/daily` too. The name can be changed when joining and in the account menu. The "not merged" caveat is shown after sign-in only, not before.

> **Amendment 2026-12-22 ([ADR-0022](0022-more-ways-to-sign-in.md)).** Apple and a code by email join Google, and a player can have more than one login. Leagues need any one of them, not Google.

> **Amendment 2026-12-22 (§8).** A league can also be read by difficulty: Overall, Easy, Medium and Hard, the same players ranked by that difficulty's Daily points. Only Overall moves anyone.

> **Amendment 2026-12-27 ([ADR-0037](0037-league-views.md)).** The same league can also be read as Today, All time and Average per day. A season is now a calendar month, not a Monday to Sunday week, and still alone decides who moves.
>
> **Amendment 2026-12-30 ([ADR-0046](0046-weekly-leagues-and-levels-on-every-view.md)).** A season is a Monday to Sunday week again.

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
- A login that already has a player signs in to that player. The guest that was on this browser is **not merged**; the screen says so after sign-in (`?signin=existing`; before it as well until the §7 amendment). Merging by the ADR-0009 §5 rules is later work.
- Every sign-in starts a new session and revokes the old one.
- Off until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.

### 3. Order and ties

Points, then the best single day, then whoever finished their last Daily first, then player id. No place is shared, so the promotion line is never ambiguous.

### 4. Leagues

Since [ADR-0049](0049-only-bronze-until-leagues-fill.md) a league holds 100, and there is only Bronze until there are enough players.

- Five: Bronze, Silver, Gold, Platinum, Diamond. Everyone starts in Bronze.
- Up to 30 players. In a full league the top 7 go up and the bottom 5 go down; smaller leagues scale down (15 players: 3 and 2), and under 3 players nobody moves. Nobody goes up on 0 points.
- A player is placed on joining, then at the start of every week, in the oldest league of their tier with room, whether or not they play ([ADR-0050](0050-a-place-comes-with-joining.md); before it, after their first finished Daily of the week). A week off changes nothing.

### 5. Placing and settling

- `league.place`, enqueued in the transaction that finishes a Daily, places the player a few seconds later. A fault in leagues can't fail a round.
- Placing locks the week's row, so a league never exceeds 30.
- `league.settle` runs every ten minutes ([ADR-0047](0047-between-two-league-weeks.md); hourly before). It settles a week from 10 minutes after it ends: a Daily started at 23:59 has under 4 minutes of clock, rests and grace, then the sweeper. Each league settles in its own transaction (points, rank and outcome on the member row; the tier on the player), and a repeat finds nothing to do.
- A tier depends on last week's result, so a Daily finished between midnight and settling waits for its place until settling is done, normally at 00:10.

### 6. Who takes part, and what is shown

- Registered players who press **Join**, after seeing the name others will see. Guests can't join.
- Others see username, points and days played. No player id or player code leaves the server.
- Only Dailies from the day of joining count, so nobody can pick the best of several guests' weeks.
- **Leave leagues** (in Settings, ADR-0047) deletes the player's league rows. Export and deletion cover every table here (ADR-0009 §7).
- Off until `LEAGUES_ENABLED=true`, which also requires sign-in to be configured.

### 7. Where sign-in appears (amendment 2026-12-22)

A design review found sign-in only at the bottom of Stats and on League, where a player rarely looks. A player wants to save progress right after a Daily, especially with a streak going. And once a name is public, they want to choose it.

- **Header.** When the server offers sign-in, the header shows **Sign in** to guests and the player's initial (name too on desktop) once signed in. Both open a dialog: for guests, the reason to sign in and Google; once signed in, the name (editable), and **Sign out** behind a confirmation.
- **After a Daily.** The Daily summary shows guests a card ("Save your N-day streak" from a two-day streak, otherwise "Save your progress"). Stats keeps the same card for guests; signed-in players see none there.
- **Return pages.** `SignInReturnTo` becomes `home | daily | league | stats` → `/`, `/daily`, `/league`, `/stats`, still a fixed list mapped on the server. The header returns to the nearest of these to the current page.
- **One notice, in the shell.** `?signin=<result>` and `?account=signed-out` are shown at the top of whichever page the browser lands on, not by each page.
- **Copy.** Before sign-in, the benefit only (keep rounds and streak, play on any device; leagues when on). The "guest rounds are not added to an existing account" caveat is told only to the players it affects, by the `existing` notice.
- **Names.** Join shows the generated name in an editable field and saves a change (`PATCH /api/v1/me/profile`, ADR-0009 §1, unchanged) before joining. Taken and blocked names are refused inline. The account dialog edits it later.
- **Nav.** An API build reserves League's place in the bar, hidden, until `/features` answers, so the bar doesn't shift when leagues are on.

No schema change and no new dependency.

### 8. Difficulty boards (amendment 2026-12-22)

Easy, Medium and Hard are different games (ADR-0020), so their points aren't equally comparable, and a summed total hides a player who is strong at one. The league screen therefore offers four views of the **same league**.

- **Overall** is today's table: every difficulty's points together. It alone decides who goes up or down (§5), so there is still one outcome a week.
- **Easy, Medium, Hard** rank the same players by that difficulty's Daily points only, with the same order: points, then the best single day of that difficulty, then whoever finished first, then id. They carry no arrows and move nobody. The last-finished time is the last update of a day on which that difficulty was played.
- A player who hasn't played a difficulty this week is on its board with 0 points and 0 days, and is told to play it.
- The API adds `boards: { easy, medium, hard }` to the active league view (additive; optional in the contract so a newer client works against an older server). Each is the same standing without `outcome`. They come from the per-difficulty scores already in `daily_progress`: no schema change.
- **Not separate leagues per difficulty.** Four groups of 30 would need four times the players, and a player would have four promotion outcomes in a week.

## Consequences

- **Known limitation, still open (ADR-0009 §4).** Someone can play the Daily as a throwaway guest, learn the answers, then play it signed in. Requiring an account makes a repeat offender one identifiable player; it does not stop this. Leagues must carry no prizes until it is dealt with, for example by flagging scores far above a player's own history. [ADR-0024](0024-bot-protection.md) holds suspicious weeks for review, but does not close this.
- Guests can still play everything. Losing the browser loses the guest, as before.
- With few players, leagues are small and mostly stay in Bronze.
- **One-way door:** `account` keyed by provider and subject. **Two-way doors:** league size, places that move, tiers, settling time.

## Before opening leagues to the public

- Legal review: names shown to strangers, and children (the ICO Children's code applies to services children are likely to use).
- ~~A way to report a username, and wider blocklists than `usernamePolicy.ts`.~~ Not needed: names are made up (ADR-0031).

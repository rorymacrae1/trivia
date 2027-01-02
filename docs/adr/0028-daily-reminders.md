# ADR-0028: Daily reminders by web push

Status: Proposed · Date: 2026-12-23 · Related: [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) (the UK day), [ADR-0009](0009-guest-identity-and-sessions.md) (player data), [ADR-0015](0015-background-jobs.md) (periodic tasks), [ADR-0023](0023-error-tracking-alerts-and-privacy-notice.md) (privacy notice), [ADR-0024](0024-bot-protection.md) (bot gate)

## Context

Streaks are the reason to come back, and the most common way to lose one is to forget. A player who opts in should get one nudge on a day they haven't finished the Daily, at an hour they choose. Nothing else in the app sends anything to a player, so this is a new outbound channel. It also brings a new runtime dependency and a new player-owned table.

## Decision

**1. Web push, with VAPID.** The browser subscribes with the server's public key. The server sends through the browser's push service (Google, Mozilla, Apple, Microsoft), with the payload encrypted end to end. We use the `web-push` package (MPL-2.0, no runtime dependencies beyond Node's crypto, 0 known vulnerabilities at adoption). It is the reference implementation of RFC 8030/8291/8292, and writing the encryption ourselves would be riskier. Declarations are kept minimal in `apps/api/src/types/web-push.d.ts`.

**2. Off until configured.** The feature is on only when all three of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https:` contact) are set; config refuses some but not all. When off, the routes aren't registered, no job runs, and `/api/v1/features` has `reminderKey: null`, so the SPA shows nothing. Changing the keys invalidates every subscription.

**3. Storage.** `push_subscription`: the endpoint (primary key), `player_id` (cascades from `player`, registered in `playerData.ts` for export and delete), the two client keys, the UK hour (0–23), `last_sent_date` and `created_at`. `t10_app` may update only the columns that change. At most 5 subscriptions per player (one per device); saving a sixth removes the oldest.

**4. Routes.** `PUT /api/v1/me/reminder` saves or moves a subscription; `DELETE /api/v1/me/reminder` removes one. Both need an existing session and **never create a player** (401 `no_session` otherwise), so they sit behind the guest gate that already ran Turnstile, which satisfies the bot-gate rule. A player can only remove their own subscriptions.

**5. Endpoint allow-list (SSRF).** The server makes outbound requests to the stored endpoint, so it must not be a URL of the client's choosing. Only `https:` with no port or credentials, on `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `web.push.apple.com`, `*.push.apple.com` or `*.notify.windows.com`. Anything else is 422 `bad_endpoint`. A new browser vendor means a change here.

**6. Sending.** An hourly periodic task (`reminders.send`) finds subscriptions whose hour is the current London hour and that haven't been sent today. It skips players who have finished all three difficulties today, and handles 500 at a time. It marks the day sent _before_ sending, so a crash sends nothing twice: at most once a day beats at least once. TTL runs to London midnight (§10). A 404 or 410 from the push service deletes the subscription.

**7. In the browser.** The service worker is the one `vite-plugin-pwa` builds (ADR-0013). It imports `public/push-sw.js`, which handles only `push` and `notificationclick`, so caching and the wait-between-rounds update are unchanged. Both files are served `no-cache`. iPhone and iPad players must add the site to the Home Screen (the ADR-0013 manifest), which Safari requires before it allows web push; there the card says so instead of offering a button. The chosen hour is also kept in local settings (`reminderHour`, additive, defaulting to null, no version bump). The card sits on the Daily summary, where a player has just seen their streak.

**8. Privacy.** `/privacy` names the stored subscription and hour, the push services as recipients, and that turning off, a gone subscription or deleting the account removes it.

**9. Whose reminder it is** (added 2026-12-27). A browser has one subscription, and it follows the player using that browser: the card saves it again whenever it is shown, signing out removes it, and deleting the account clears it. Saving never clears `last_sent_date`, so moving the hour can't make a second reminder in one day. An hour that has already begun starts tomorrow, and the card says so. After one or two finished levels the text says a level is left, not that all three are waiting.

**10. Two reminders at once** (added 2026-12-28). On an iPhone, a reminder that hadn't appeared at its hour and one sent an hour later (after turning it off and on) showed side by side, because iOS ignores a notification's `tag` ([WebKit 258922](https://bugs.webkit.org/show_bug.cgi?id=258922)). So `push-sw.js` closes older reminders before showing a new one, one push at a time. The push carries a `Topic`, so a reminder still waiting for the same subscription is replaced, and its TTL now runs to London midnight instead of 12 hours. Marking the day sent is conditional, so two runs of the job can't both send. Turning the reminder off deletes the row, `last_sent_date` included, so turning it on again for a later hour can still bring a second reminder that day.

**11. Asked for after any level** (added 2027-01-02). The card on the Daily summary was only reached from a round once all three levels were done, so a player who played one was never asked. Today's Daily results now offer it too, under "Next round", and both places show it only as an offer: while the reminder is off, with a "Not now" that keeps it away for 7 days (kept in this browser), and not once notifications are blocked. iPhone and iPad in Safari get the Home Screen card instead, which names the reminder as the reason. Permission is still asked only from a tap.

## Options considered

| Option                                | Why not                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------ |
| Email reminders                       | Most players have no email with us; another consent and unsubscribe flow |
| A hosted push vendor (OneSignal etc.) | Another processor, an SDK in the page, and their tracking                |
| Write RFC 8291 encryption ourselves   | Easy to get subtly wrong; the dependency is small and widely used        |
| Any endpoint the browser returns      | The server would request URLs a client chose (SSRF)                      |
| Mark sent after the push succeeds     | A crash or retry between send and mark sends two reminders               |
| A full PWA with offline caching       | Much larger change with its own staleness bugs; not needed for reminders |

## Consequences

- One more runtime dependency in the API and one more table, both covered by integration tests (`reminders.test.ts`).
- Staging and production need a key pair generated once (`.env.example`, `render.yaml`).
- Reminders depend on the browser vendor's push service being up; a missed hour isn't retried.
- iOS players must install to the Home Screen first; some won't.

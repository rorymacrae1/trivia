# ADR-0013: PWA first, native store apps later (Capacitor)

Status: Proposed · Date: 2026-12-08 · Implements: [PRD](../../PRD.md) v1.2 §9.2, §10 FR-024, §11.3, §12.1 · Amends: [ADR-0009](0009-guest-identity-and-sessions.md) (session transports, CORS), [ADR-0011](0011-data-model.md) (`player_session.transport`, `push_subscription`) · Related: [ADR-0008](0008-backend-architecture.md), [ADR-0012](0012-scale-and-capacity.md)

> **Amendment 2026-12-23 (M7a built).** Where this differs from §1, this wins.
> - **Pages:** network first, then the stored page after 4 s or on failure (`pageOrStoredPage` in `apps/web/vite.config.ts`). Nothing but the app's own files is stored. Stats offline says it needs a connection; the "last loaded view" is not built, because it would mean storing API responses.
> - **No connection (2026-12-27):** a panel says so on every page but a live round, and the buttons that lead to a round are off until the game answers again. A network with no internet counts as no connection (`apps/web/src/lib/connection.ts`).
> - **Updates:** a page loaded from the network can already be the new version. Then the waiting worker is switched on silently; otherwise "A new version is ready" shows on Home and the results pages (`src/lib/appUpdate.ts`).
> - **Install:** one rule for both platforms, two finished Dailies, shown on the Daily summary and Stats, quiet for 30 days after "Not now" (`InstallCard`). Home also has a small "Get the app" button in any browser that can install it, from the first visit (`GetAppButton`); "Never on first visit" in §1 now applies to the card only.
> - **Install, changed 2027-01-02:** offered from the first finished round (not two finished Dailies), also on today's Daily results, and quiet for 7 days after "Not now" instead of 30. The owner wants more players installing and turning reminders on.
> - **iOS facts, now checked:** since iOS 17.2 Safari copies its cookies to a Home Screen app when it is added; storage stays separate afterwards. Since iOS 26 any site opens as a web app by default. The device test of our own `HttpOnly` cookie is still to do; if it passes, M7c (transfer code) isn't needed.

## Context

User decision: ship a **PWA first**, then **Android and iOS store apps**. Research facts supplied with the decision (not re-verified here; items marked *unconfirmed* stay so):

| Platform fact | Consequence |
|---|---|
| iOS Web Push exists since iOS 16.4, **only for Home-Screen-installed web apps**, needs a user gesture and a visible notification | Push on iOS requires install first; no silent push |
| Safari-tab ITP deletes script-writable storage after 7 days without interaction; installed web apps are exempt but storage is best effort (`navigator.storage.persist()` is heuristic); quota up to ~15 % of disk | Identity must not live in localStorage |
| Server-set `HttpOnly; Secure` first-party cookies are not capped; JS-set cookies are capped at 7 days | ADR-0009's cookie works in Safari tabs and installed apps |
| iOS has no install prompt (Share → Add to Home Screen) | Install is guided, not prompted |
| iOS 18/26 changes to web apps | *Unconfirmed* |
| Whether an installed iOS web app shares cookies/storage with Safari | *Unconfirmed* (treat as "may not") |
| Capacitor app origin is `capacitor://localhost` (iOS) or `https://localhost` (Android); an API on another domain is cross-site | Cookie sessions are fragile in native shells |
| iOS blocks third-party cookies by default; `WKAppBoundDomains` workaround (max 10 domains); `CapacitorCookies`/`CapacitorHttp` are off by default | Same |
| SameSite handling and Android WebView cookie defaults in Capacitor | *Unconfirmed* |
| A Trusted Web Activity can't share cookies/localStorage with the host app | Capacitor fits better than TWA |
| Bearer tokens for native builds | **Inference**, not official guidance |

Store rules: Apple 4.2 (not a repackaged website: add native value such as push, haptics, offline; a judgment call), 5.1.1(v) in-app account deletion, 4.8 Sign in with Apple (or an equivalent) when other social logins are used for the primary account, IAP for digital subscriptions and ad removal (3.1.1/3.1.2), ATT for tracking. Google Play: in-app deletion plus a web deletion link, Data safety form, Play Billing for subscriptions/ad-free, target API 36 for new apps and updates from 31 Aug 2026 (extension to 1 Nov 2026).

## Decision drivers

| Driver | Implication |
|---|---|
| Ship once, reach every device | PWA on the existing SPA; no second UI codebase |
| Keep the guest's identity | Identity in a server-set HttpOnly cookie (web) or OS secure storage (native), never localStorage |
| Fairness and no answer leakage | Service worker never caches API responses or answers |
| Cheap store wrap later | Platform features behind ports now; no web-only assumptions in domain or hooks |
| Store compliance | Deletion, Sign in with Apple, IAP, ATT and Data safety designed in, not retrofitted |

## Options considered

### Native path

| | **Capacitor (bundled web assets) (chosen, after the gate)** | TWA (Android) + nothing on iOS | Capacitor with `server.url` pointing at the live site | React Native rewrite |
|---|---|---|---|---|
| Code reuse | Full SPA + domain | Full on Android only | Full | Domain only; new UI |
| Apple 4.2 risk | Medium (native features required) | n/a | **High** (literally a website) | Low |
| Offline shell, native push, haptics | Yes, via plugins | Android only | Partial | Yes |
| Session model | Bearer token (cross-site to API) | Separate cookie jar from Chrome | First-party cookie | Bearer |
| Effort | Medium | Low | Low | **High** |

### Service worker tooling

| | **`vite-plugin-pwa` (Workbox, `generateSW` + small custom handlers) (chosen)** | Hand-written SW |
|---|---|---|
| Precache manifest from Vite build | Generated, hashed | Manual, error-prone |
| Update lifecycle | Built-in prompt mode | Manual |
| Dependency | Dev dependency + Workbox runtime in `sw.js` | None |

The new build-time dependency is covered by this ADR.

## Decision

### 1. PWA scope (milestone M7)

**Manifest** (`/manifest.webmanifest`, `no-cache`): `id: "/"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `name`/`short_name`, `theme_color`/`background_color` from tokens, icons 192 and 512 plus maskable, `apple-touch-icon` link in `index.html`. Display mode is detected with `matchMedia('(display-mode: standalone)')`, not a query string.

**Service worker: offline shell only.**

| Request | Strategy |
|---|---|
| Navigations | Network first; offline → cached app shell, which renders an "You're offline. Rounds need a connection" state on Home, Stats (last loaded view) and How to play |
| `/assets/*` (hashed) | Precached, cache first |
| `/api/*`, `/api/v1/c/*` | **Network only. Never cached by the SW.** (The CDN caches capability payloads, ADR-0012 §4) |
| `/ingest/*` | Network only |

- Update flow: a new SW waits; the app shows "Update available" only on Home or Results, never during a round; reloading activates it.
- `sw.js` and the manifest are `no-cache`. CSP stays `default-src 'self'` (covers `worker-src` and `manifest-src`).
- Live rounds stay online-only (ADR-0010 consequence). The ordered action queue with retries (ADR-0010 §7) rides out short drops within the grace window.

**Install guidance**

| Platform | Behaviour |
|---|---|
| Chromium (Android, desktop) | Capture `beforeinstallprompt`; show our own "Install app" action after the player's second finished Daily, or from Profile. Never on first visit |
| iOS Safari, not standalone | One dismissible sheet with Share → Add to Home Screen steps, shown when the player taps "Get daily reminders" or after a 3-day streak. Not shown again for 30 days after dismissal |
| Installed | Hide install UI. Call `navigator.storage.persist()` once (best effort; identity doesn't depend on it) |

**Identity continuity on install (iOS).** Because Safari and the installed app may not share cookies (*unconfirmed*), M7 starts with a device test. If they don't share, ship a **device transfer code**: `POST /api/v1/me/transfer` (authenticated) returns a single-use code valid 10 minutes, shown as text and a link; `POST /api/v1/session/claim` in the installed app binds a new session to the same player. Rate limited (ADR-0009 §4). Registration (post-MVP) is the long-term answer.

### 2. Push strategy

- **Scope (FR-024, "Could"):** opt-in daily reminder at a player-chosen London hour and opt-in streak-at-risk reminder at 20:00 London. At most one notification per player per day. No marketing pushes. No spoilers in payloads.
- **Permission:** requested only from a tap on "Remind me" (Results or Profile), never on load. iOS shows the install sheet first if not standalone.
- **Delivery:** Web Push with VAPID (`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` in the secret store). Every push shows a visible notification. Subscriptions in `push_subscription` (ADR-0011 amendment); `404`/`410` from the push service deletes the row. Fan-out runs as jobs with ±15 min jitter (ADR-0012 §6) so reminders don't create a self-inflicted peak.
- **Native later:** the same table with `platform = 'apns' | 'fcm'`; the plugin choice is made at the native gate.
- Push endpoints are personal data: included in export, cascaded on delete.

### 3. Session strategy: one session model, two transports

| | Web and installed PWA | Capacitor builds |
|---|---|---|
| Transport | `__Host-t10_sid` cookie (ADR-0009 §2, unchanged) | `Authorization: Bearer <token>` |
| Token | 32 random bytes; DB stores `HMAC-SHA-256(pepper, token)` | Same format, same table |
| Client storage | Browser cookie jar (HttpOnly) | OS secure storage (Keychain/Keystore) via a plugin chosen at the gate. **Never** WebView localStorage |
| Creation | Lazy, in `ensurePlayer` on first write | Explicit `POST /api/v1/sessions { transport: 'bearer' }` on first launch; token returned once in the body with `Cache-Control: no-store` |
| CSRF defence | ADR-0009 §3 (SameSite, JSON-only, `Sec-Fetch-Site`/`Origin`) | Not ambient, so not CSRF-exposed. JSON-only still enforced |
| CORS | None (same origin) | Allowlist `NATIVE_ORIGINS` (`capacitor://localhost`, `https://localhost`), **no** `Allow-Credentials`, allowed headers `Authorization, Content-Type, Idempotency-Key` |
| Precedence | — | If `Authorization` is present, cookies are ignored. A cookie-authenticated request from a native origin is rejected |
| Revocation, expiry | Sliding 400 days | Sliding 400 days, rotated on registration and on transfer claim |

Why not cookies in Capacitor: cross-site to the API, third-party cookies blocked on iOS by default, the workarounds are capped or off by default, and SameSite behaviour is unconfirmed. Why not bearer on the web: any XSS could read it (ADR-0009 options). The bearer path is **designed now and built only after the native gate**; `player_session.transport` is added in M5c so no later migration touches the hottest identity table.

### 4. What stays portable now (cheap to keep, expensive to retrofit)

1. All HTTP goes through one `apiClient` with a pluggable auth transport and a configurable base URL (`VITE_API_BASE`, default same origin). Built in M5f.
2. Share links and deep-link targets built from `PUBLIC_ORIGIN` config, not `window.location`. Routes stay stable paths so they can become Universal Links / App Links (`/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json`) later.
3. Platform features behind a `platform` port in `src/lib/`: share, clipboard, haptics, push subscribe, install, secure token storage. Web implementations now; Capacitor plugins later.
4. Persistence only through the storage adapter (ADR-0004), so it can swap to a native preferences store.
5. No third-party cookies, cross-origin iframes or third-party scripts; analytics through our own port (ADR-0008 §9).
6. Nothing essential depends on the service worker (WebView SW support in Capacitor is *unconfirmed*).
7. Layout respects `env(safe-area-inset-*)`; no reliance on `beforeunload`.
8. Account deletion and export already exist as API calls (ADR-0009 §7) and get an in-app screen in M7.

### 5. Store-compliance checklist (for the native gate)

| Requirement | Our answer | Status |
|---|---|---|
| Apple 4.2 minimum functionality | Native push (APNs), haptics on answer feedback, offline shell, deep links, widgets optional | Judgment call; decide feature set at the gate |
| Apple 5.1.1(v) in-app deletion | Profile → Delete account calls `DELETE /me` for guests and registered players | Endpoint exists; screen in M7 |
| Apple 4.8 Sign in with Apple | Provider set is email magic link + Apple + Google (ADR-0009 §5), so Apple is offered whenever Google is | Designed; post-MVP |
| Apple 3.1.1/3.1.2 IAP | Any ad-free or subscription sold in-app uses StoreKit / Play Billing; server keeps a provider-neutral `entitlement` (player, product, source `apple`/`google`/`web`, expiry) | Blocked on monetisation decision |
| Apple ATT | Not required while there is no cross-app tracking: cookieless first-party analytics, no ad SDK. Adding an ad SDK reopens this | Designed |
| Privacy labels / Google Data safety | Derived from ADR-0009 §7 data table plus push endpoints and analytics events | To write at the gate |
| Google in-app deletion + web deletion link | In-app as above; `/account/delete` web page (registered players sign in by magic link, then delete; guests are told to delete in-app) | Post-registration |
| Google Play Billing | As IAP row | Blocked on monetisation |
| Google target API 36 | Required for new apps/updates from 31 Aug 2026 (extension to 1 Nov 2026), so already in force at the gate | Check the then-current level at the gate |

### 6. Native decision gate (plan M9)

Build native apps only when **all** hold:

1. Post-launch evidence that the PWA retains: D7/D30 retention and DAU trend meet the targets set after beta (PRD §13).
2. Evidence that native adds value: installed-PWA share, push opt-in rate and push-cohort retention vs non-push cohort, iOS share of traffic.
3. Registration (or the transfer code) is live, so installing the app doesn't strand a guest's streak.
4. Monetisation decision made (IAP and entitlement scope known).
5. A Capacitor spike on real iOS and Android devices proves: bearer session, CORS allowlist, deep links, native push, offline shell, in-app deletion, target API level.
6. A native feature list that the team judges sufficient for Apple 4.2.

## Consequences

- PWA adds a manifest, a service worker and install/push UI; no change to the game rules or the API contract except the transfer and push endpoints.
- **One-way doors:** cookie for web and bearer for native as the two transports; `player_session` shared by both; never caching API responses in the SW.
- **Two-way doors:** SW tooling, install-prompt timing, reminder times, Capacitor vs another shell (until the gate).
- **Risks:** iOS installed-app cookie isolation (*unconfirmed*; mitigation: device test first, transfer code); Apple 4.2 rejection (mitigation: native features before submission); WebView cookie/SW behaviour (*unconfirmed*; mitigation: bearer and SW-optional design); iOS 18/26 web-app changes (*unverified*; re-check at M7 start).

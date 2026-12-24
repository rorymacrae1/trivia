# ADR-0009: Guest identity and sessions

Status: Proposed · Date: 2026-12-08 · Implements: [PRD](../../PRD.md) v1.1 §4.1, §4.2, §11.3 · Related: [ADR-0008](0008-backend-architecture.md), [ADR-0011](0011-data-model.md), [ADR-0007](0007-daily-reset-europe-london-and-any-order.md) §6 · Amended by: [ADR-0013](0013-pwa-and-native-path.md) (bearer transport for native), [ADR-0012](0012-scale-and-capacity.md) (rate-limit store)

> **Amendment 2026-12-08 (PRD v1.2).** Decided: usernames generated and editable (§1); one session table with two transports, cookie for web/PWA and bearer for Capacitor builds (§2, §3, ADR-0013 §3); registration providers email magic link + Apple + Google, post-MVP (§5); EU data residency and cookieless analytics (§7); device transfer code (§8). Rate limits extended (§4).

> **Amendment 2026-12-24 ([ADR-0031](0031-made-up-names-only.md)).** Usernames can no longer be typed: the player swaps one made-up name for another (`POST /me/name`). §1's blocklist and reserved words are gone with it.

> **Amendment 2026-12-21 ([ADR-0019](0019-sign-in-and-weekly-leagues.md)).** Google sign-in is built first (§5): `account` stores the provider's subject id and no email address. Signing in to an existing player does not merge the current guest yet.

> **Amendment 2026-12-22 ([ADR-0022](0022-more-ways-to-sign-in.md)).** Apple and email are built (§5). Email uses a six-digit code instead of a magic link, and stores the address.

## Context

Players start as guests with no registration (PRD §4.1). Their progress must persist across visits on the same device (PRD §19.2), and registration later must link credentials to the **same** player without duplicates (PRD §4.2). Identity must be independent of the authentication mechanism. The prototype keeps history in localStorage (`t10:v1:history`, `t10:v1:daily`), which a server identity replaces.

## Decision drivers

| Driver | Implication |
|---|---|
| Zero-friction start | No form, no consent wall for strictly necessary storage |
| Session theft resistance (PRD §11.3) | Token not readable by JS; revocable server-side |
| Fair daily attempts | Attempts keyed by server player id, not by device state |
| Privacy (UK GDPR / PECR; region open) | Minimal personal data, deletion and export on request |
| Small ops footprint | No extra infrastructure (no Redis) for MVP |

## Options considered

### When to create the guest

| Option | Pros | Cons |
|---|---|---|
| Eager: SPA calls `POST /session` on every first load | Matches PRD §4.1 step order literally | Every crawler or bounce creates a player row; needs pruning |
| **Lazy: create on the first write (chosen)** | Rows only for people who play; no pruning job for empties | Read endpoints must handle "no player yet" (they return empty progress) |

Lazy creation still meets the PRD's intent: identity, profile and session are created on the server, transparently, before anything is persisted, and the player starts immediately.

### Session mechanism

| Option | XSS exfiltration | Revocation | CSRF exposure | Complexity |
|---|---|---|---|---|
| **Opaque random token in an httpOnly cookie, hash stored in DB (chosen)** | Not readable by JS | Delete the row | Yes, mitigated below | Low |
| JWT in an httpOnly cookie | Not readable | Needs a denylist or short TTL + refresh | Yes | Medium, no benefit at this scale |
| Bearer token in localStorage | **Readable by any XSS** | Delete the row | None | Low, but weakest |

## Decision

### 1. Guest creation

- Any state-changing endpoint (start round, profile update, import) runs an `ensurePlayer` hook: with no valid session, it creates in one transaction a `player` (`kind = 'guest'`), a `player_profile` (generated username and unique `player_code`, default avatar), and a `player_session`, then sets the cookie.
- Read endpoints without a session return empty progress, never an error, and never create a player.
- `GET /api/v1/me` returns `{ playerId, kind, profile, streak }` or `204` with no session.
- ~~Generated usernames are the default until PRD §18 "Guest profiles" is decided; the player can change it.~~ **Decided:** usernames are generated (adjective + noun + 2–4 digits from curated, profanity-checked word lists) and editable via `PATCH /me/profile`. Edits pass a blocklist and reserved-word check (`admin`, `top10`, staff names), the existing length and case-insensitive uniqueness constraints (ADR-0011), and the rate limit in §4. Visibility to other players is decided with social privacy (PRD §18).

### 2. Session cookie

| Attribute | Value | Why |
|---|---|---|
| Name | `__Host-t10_sid` | `__Host-` forces `Secure`, `Path=/` and no `Domain`, so no subdomain can set or read it |
| Value | 32 random bytes, base64url | 256-bit, unguessable |
| `HttpOnly` | yes | Not readable by scripts |
| `Secure` | yes | HTTPS only (localhost is exempt in browsers for dev) |
| `SameSite` | `Lax` | Not sent on cross-site POST/fetch; still sent on top-level navigation from a shared link |
| `Max-Age` | 400 days, **sliding** (re-issued when `last_used_at` is older than 24 h) | 400 days is the cap modern browsers apply to cookie lifetimes (RFC 6265bis); verify per browser at build |

- The DB stores `token_hash = HMAC-SHA-256(SESSION_TOKEN_PEPPER, token)`, never the token. A database leak alone yields no usable sessions.
- Lookups by `token_hash` (unique index). Expired or revoked rows are rejected and cleared by a daily job.
- One player can have many sessions (one per browser). `DELETE /api/v1/session` revokes the current one.
- **Same origin is required.** The SPA and `/api/v1` are served from one origin (ADR-0008 §3). Safari's tracking prevention can cap cookies set by a server that appears third-party to the page (for example a CNAME to a different IP range) to 7 days. A same-origin reverse proxy avoids that; **verify on the chosen host with a real Safari device in M5c.**
- **Second transport (ADR-0013 §3).** `player_session.transport` is `cookie` or `bearer`. Bearer sessions use the same token format and hash, are sent as `Authorization: Bearer`, are created explicitly by `POST /api/v1/sessions { transport: 'bearer' }`, and are stored by native apps in OS secure storage. When `Authorization` is present, cookies are ignored. The column ships in M5c; the bearer path is built only after the native gate. Bearer for native is an inference from Capacitor's cross-site origin, not official guidance.

### 3. CSRF and CORS

Defence in depth, no CSRF token needed:

1. `SameSite=Lax` cookie.
2. All unsafe methods require `Content-Type: application/json` (cross-origin JSON forces a CORS preflight, which the API does not grant).
3. All unsafe methods require `Sec-Fetch-Site: same-origin` when present, otherwise an `Origin` equal to `PUBLIC_ORIGIN`. Requests with neither are rejected.
4. No CORS headers at all for web (same origin). ~~If a separate API origin is ever required, it must be same-site, with an explicit allowlist and `credentials: true`, in a new ADR.~~ **Native exception (ADR-0013 §3):** CORS allowlist for `NATIVE_ORIGINS` only, without `Allow-Credentials`, bearer only. A cookie-authenticated request carrying a native `Origin` is rejected. Bearer requests skip checks 1 and 3 (no ambient credential) but keep check 2.

Existing CSP (`default-src 'self'`, `script-src 'self'`) stays the primary XSS control.

### 4. Rate limiting

`@fastify/rate-limit`, keyed by player id when a session exists, otherwise by client IP (`TRUST_PROXY` set to the host's proxy hop count so the IP is the real client). Limits are **estimates** to tune with beta data:

| Endpoint | Limit |
|---|---|
| Guest creation (first write without a session) | 10 / hour / IP |
| `POST /rounds` | 30 / min / player |
| `POST /rounds/:id/actions` | 60 / min / player (a round needs ≤ ~15) |
| `POST /me/import` | 5 / day / player |
| `PATCH /me/profile` | 20 / hour / player |
| `POST /sessions` (bearer guest creation, native) | 10 / hour / IP |
| `POST /me/transfer` (device transfer code) | 5 / hour / player |
| `POST /session/claim` | 10 / hour / IP; codes single-use, 10 min TTL |
| `POST /me/push-subscriptions` | 10 / day / player |
| Magic-link request (post-MVP) | 5 / hour / email address and 20 / hour / IP |
| OAuth / magic-link callback (post-MVP) | 20 / hour / IP |
| Everything else | 300 / min / IP |

All values are **estimates** to tune with beta data. The late-answer grace (2 s, ADR-0010) is separate from rate limiting.

- MVP store: in memory, per instance. With N instances the effective limit is N×; accepted while N ≤ 2, backed by coarse per-IP WAF rules at the CDN. From ADR-0012 Stage 2: a managed Redis-compatible store, used for rate limits only (two-way door).
- Daily one-attempt is enforced by a database constraint (ADR-0011), never by rate limits.
- **Known limitation:** clearing cookies creates a new guest who can replay today's Daily after seeing the answers. Harmless without leaderboards; Daily leaderboards (post-MVP) need a mitigation (for example registered-only eligibility or first-attempt-per-device signals) in their own ADR.

### 5. Optional registration later (design reserved, not built in MVP)

- An `account` table (`player_id`, `provider`, `provider_subject`, unique on `(provider, provider_subject)`) attaches credentials to the **current** player. The player id never changes.
- **Providers decided (post-MVP):** email magic link, Sign in with Apple, Google. Apple is offered wherever Google is (App Store 4.8, ADR-0013 §5). Magic links are single-use, short-lived (≤ 15 min, **estimate**), stored hashed, and open the app via Universal/App Links in native builds. The transactional email provider (EU region) and native sign-in mechanics are chosen in the registration ADR (new runtime dependencies). Registered players get a web deletion page `/account/delete` (Google Play requirement).
- Linking when the credential is new: insert `account`, set `player.kind = 'registered'`, in one transaction.
- Linking when the credential already belongs to another player (signed up on device A, now a guest on device B): sign in as A, then offer to merge B into A in one serialisable transaction. Merge rules: rounds move to A; for a Daily `(date, difficulty)` held by both, keep the earlier `started_at` and mark the other `superseded`; recompute daily progress and streak from rounds; mark B `merged_into = A`. Details in a future ADR with the provider choice.

### 6. Importing prototype localStorage history

**Decision: yes, one-time, history and personal stats only.**

| Option | Outcome |
|---|---|
| No import | Prototype testers lose history; simplest |
| Import trusted as-is | Client-claimed scores enter server data |
| **Import, re-scored on the server, flagged `source = 'import'` (chosen)** | History kept; nothing unverified counts for fairness |

- After the API cutover (plan M5f), on first load the client reads `t10:v1:history` and `t10:v1:daily` through the existing `readKey` (migrated, Zod-validated) and, if `t10:v1:imported` is absent, offers "Bring your past rounds to this device's profile". The player can decline.
- `POST /api/v1/me/import` with `Idempotency-Key`, body `{ format: 't10-local-v2', results: RoundResult[] }`, ≤ 500 results, ≤ 1 MB.
- The server validates with Zod and **recomputes every record's points by running the matcher on `input`** against the question's current version, ignoring client `points` and `score`. Unknown question ids are kept as unscored records.
- Imported rounds: `source = 'import'`, `leaderboard_eligible = false`, never count toward streaks, achievements or Daily attempts. Prototype Daily content is not the production schedule (ADR-0007 §5), so imported Daily rounds can't consume a live attempt. Unique `(player_id, source_round_ref)` makes repeats no-ops.
- On success the client writes `t10:v1:imported = { at, count }` and leaves the old keys in place for two releases, then deletes them. An in-flight `active-round` is not imported.
- Streak carry-over is **not** offered (two-way door; add later if testers ask).
- **Implementation notes (M5e, 2026-12-18):**
  - *Unknown question ids.* `round_question` references `question_version`, so a record for an unknown id cannot be stored. Instead of "kept as unscored records", the whole result is returned in `rejected` with reason `unknown_question`. Question ids are never deleted or reused, so this only happens to tampered or corrupt data.
  - *Dedupe key.* `source_round_ref = <prototype roundId>@<startedAt ms>`, because the prototype identifies a round by both (`buildRoundHistory`). The same round sent twice in one body, as it is when it sits in both `t10:v1:history` and `t10:v1:daily`, is stored once.
  - *Idempotency.* The `Idempotency-Key` header is required, but no response is stored. A retry finds every ref already present and returns `alreadyImported` instead of `imported`, and the client treats both as success.
  - *Validation per result.* The body shape is checked with Zod (400 for the whole request). Each result is then checked on its own: 1–6 matching questions, started after 2025-01-01, finished no more than 5 minutes after server time, Daily rounds timed with a valid `dateKey`, answers ≤ `ANSWER_MAX_LENGTH`. A failure rejects only that result, so one bad record can't block an import forever.
  - *Re-scoring.* Each answer is matched with `matchAnswer` against the question's current version. The client's `points`, `score` and `maxScore` are ignored. Imported rounds never run round finalisers, so they never reach `daily_progress`, `player_streak`, `daily_attempt` or the `round_finished` job.
  - Limit: `RATE_LIMIT_IMPORT_PER_DAY` (default 5).
- **Client (M5f, 2026-12-18):** in API mode Home shows the offer when `t10:v1:history` / `t10:v1:daily` hold finished rounds and `t10:v1:imported` is absent. Results are deduplicated by `roundId@startedAt`, capped at the newest 500 and split into bodies under 1 MB (one Idempotency-Key per body). "Bring them over" writes `t10:v1:imported = { at, count, declined: false }` once every body succeeds; a failure leaves the offer open. "No thanks" writes `{ at, count: 0, declined: true }`, so the offer never returns. The old keys are left in place, as above.

### 7. Privacy, retention and deletion

| Data | Classification | Retention |
|---|---|---|
| Player id, session hashes | Pseudonymous identifier | Sessions: until expiry or revocation + 1 day |
| Username, avatar | Personal if the player uses their real name | Life of the player |
| Rounds, answers (free text) | Gameplay data, may contain anything the player typed | Life of the player |
| IP address, user agent | Personal data | **Not stored in the DB.** Request logs only, 30 days (**estimate**, set with the hosting/logging vendor) |
| Push subscription endpoint and keys (M7) | Personal data | Until unsubscribed, rejected by the push service (`404`/`410`), or player deletion |

- **Residency (decided):** database, backups, logs and analytics are stored in one EU region (ADR-0012). UK→EEA transfer relies on UK adequacy regulations (confirm in the legal review).
- The session cookie is **strictly necessary**, so it needs no consent banner under UK PECR / EU ePrivacy. ~~Analytics must be cookieless or behind consent (open question).~~ **Decided:** analytics is cookieless and EU-hosted, with gameplay KPIs computed from our own database (ADR-0008 §9). Whether pseudonymous server-side events need consent is in the legal review.
- `GET /api/v1/me/export`: JSON of profile, rounds, answers, daily progress and streak (data portability / subject access).
- `DELETE /api/v1/me`: hard delete in one transaction; `ON DELETE CASCADE` from `player` removes sessions, profile, rounds, answers, progress, streak and push subscriptions, and enqueues deletion of the pseudonymous id at the analytics vendor. Clears the cookie (or revokes the bearer token). Logs age out. Aggregated, anonymised analytics are kept. Available in-app on every platform (App Store 5.1.1(v), Google Play).
- **Inactive guests:** a guest whose last session use is older than 400 days can no longer hold a valid cookie, so the data is unreachable; a monthly job deletes it.
- Children's data, lawful basis wording and the privacy notice need a legal review before public launch (region now decided).

### 8. Device transfer code (added 2026-12-08)

For a guest moving between Safari and an installed iOS web app (which may not share cookies, *unconfirmed*) or, later, to a native app: `POST /api/v1/me/transfer` returns a single-use code (8 Crockford base32 chars, 10-minute TTL, stored hashed); `POST /api/v1/session/claim { code }` on the other device creates a new session (cookie or bearer) for the same player and rotates nothing else. Built in M7 only if the device test confirms the need (ADR-0013 §1).

## Consequences

- Clearing site data or switching browsers loses a guest's identity; only registration (later) solves it. Same as today, but no longer subject to Safari's 7-day localStorage eviction for inactive sites.
- No Redis, no JWT library, no CSRF token plumbing.
- **One-way doors:** cookie name and token-hash format (changing them logs everyone out), player id independent of auth.
- **Two-way doors:** rate-limit values and store, lazy vs eager creation, streak carry-over on import.

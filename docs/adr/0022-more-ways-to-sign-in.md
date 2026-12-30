# ADR-0022: Apple, a code by email, and more than one login

Status: Proposed · Date: 2026-12-22 · Implements: [PRD](../../PRD.md) §4.2 · Builds on: [ADR-0009](0009-guest-identity-and-sessions.md) §5 (providers decided: email, Apple, Google), [ADR-0019](0019-sign-in-and-weekly-leagues.md) §2 (Google, built first)

> **Amendment 2026-12-30 ([ADR-0042](0042-facebook-sign-in.md)).** Facebook is added after all (§1).

## Context

Google was the only way in, so a player without a Google account could not keep a streak or join a league. ADR-0009 had already chosen email, Apple and Google. With several ways in, a player can also end up with two accounts by picking a different one on a new device.

## Decision

### 1. Which methods

| Method                          | Decision  | Why                                                                                                                         |
| ------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------- |
| Google                          | Kept      | Free, and most players have one                                                                                             |
| **Sign in with Apple**          | **Added** | Quick on Apple devices, and planned for the store apps (ADR-0013 §5)                                                        |
| **Six-digit code by email**     | **Added** | Works for everyone, with no third-party account                                                                             |
| Passkeys                        | Later     | The strongest option, but a passkey is tied to the site's domain, and the final domain isn't chosen. Moving would lose them |
| Facebook, Microsoft, X, Discord | No        | More buttons to choose between, for few extra players                                                                       |
| Passwords                       | No        | Something to steal, reset and forget; the email code does the same job                                                      |

Each method is off until its settings are present. Any one of them is enough for leagues.

**Library or our own code.** Better Auth 1.7.31 was reviewed on 2026-12-22 and not adopted. It covers all three methods and more, but its guest feature makes a new user at sign-in and deletes the guest, so we would have to move rounds, streaks and league rows ourselves; it keeps a name and email for every user by default; and it would replace working sessions. Look again before adding passkeys, two-factor, passwords or native sign-in.

### 2. Apple

- The Google flow is now shared (`oidc.ts`); Apple's part is `apple.ts`. `state` and `nonce` as before. No PKCE, because Apple's web documentation has none; the exchange is protected by our secret.
- No scope is asked for, so Apple shares no name or address, and we store only its subject id. It also lets Apple answer with a plain redirect. With a scope it must be a cross-site POST, on which our `SameSite=Lax` attempt cookie would not be sent.
- Apple's client secret is a token we sign with the `.p8` key (ES256). One is made for each exchange and lasts five minutes, so nothing expires unnoticed after six months.
- The attempt cookie names its provider, so an answer from one can't finish an attempt at the other.
- **Before the store apps:** Apple expects tokens to be revoked when an account is deleted (TN3194), which means storing a refresh token. On the web we store none.

### 3. A code by email, not a link

ADR-0009 planned a magic link. A code replaces it:

|                          | Link                                                                                           | **Code (chosen)**                      |
| ------------------------ | ---------------------------------------------------------------------------------------------- | -------------------------------------- |
| Keeps the guest's rounds | Only if it opens in the same browser. Mail apps often open their own, which has no guest there | Always: it is typed where the guest is |
| Mail scanners            | May open the link first and use it up                                                          | Nothing to open                        |
| Effort                   | One tap                                                                                        | Six digits                             |
| Phishing                 | Weak                                                                                           | Weak                                   |

- The code works once, for 10 minutes, only in the browser that asked (a random token in `__Host-t10_email`), with 5 tries.
- Limits: 5 codes an hour and 10 a day per address, counted in the database so they hold across instances; `RATE_LIMIT_SIGN_IN_PER_HOUR` per IP for sending, and again for checking. At worst someone guesses at one address with odds of about 1 in 20,000 a day. Someone can also use up an address's codes for a while; other ways in still work. The caps are also the bound on guessing, so they are not loosened to prevent that. Counting per address _and_ requester would need the requester stored (a hash of the IP, with a migration); not done, and worth it only if this is seen in practice.
- The answer never says whether an address has an account.
- **The address is stored**, in lower case, as the account's subject: it is the login. It is in the player's export and goes with deletion. Only trimmed and lower-cased: `name+tag@gmail.com` and `name@gmail.com` are two accounts, and a mailbox under two spellings (`googlemail.com`) is too. `email_code` holds addresses for about a day (`retention.email_codes`, hourly) and only hashes of codes.
- **Vendor: Brevo**, over plain `fetch`, no new dependency. It states that data is hosted in the EU, which ADR-0009 §7 requires; Resend can send from Ireland but keeps account data in the US. Free for 300 emails a day. Only `platform/email.ts` knows the vendor.
- It needs a domain we own, verified in Brevo. A `vercel.app` address can't be used.

### 4. Adding a login

- A signed-in player can add another method from the account dialog (`link: true` on the same endpoints). It then opens the same player. The session stays.
- The player who started must still be the one signed in when the provider answers.
- A login that already opens another player is refused (`?signin=taken`) and nothing changes. Merging players is still later work (ADR-0009 §5).
- One login of each kind per player. Accounts are **not** joined because an address matches: we don't keep the address Google sends, and joining on it can hand over an account.
- Removing a login is not built. It must never remove the last one.

### 5. Screens

- The same choices, in the server's order, appear in the header dialog, on the save-progress card and on League. The email form opens in place.
- Apple is waiting on a paid membership and email on our own domain. While a method's settings are missing, its button is shown disabled ("Apple coming later", "Email coming later"). Setting `APPLE_*`, or `BREVO_API_KEY` and `EMAIL_FROM`, turns it on with no code change.
- Guests are told to sign in the same way as on their other device.
- Google and Apple buttons are white with the provider's own mark, which both sets of rules allow.

## Consequences

- Migrations 0021 and 0022: a new `email_code` table, and `account.provider` accepts `apple` and `email`.
- `SESSION_TOKEN_PEPPER` also hashes codes. Changing it cancels codes in flight, but not accounts.
- We now hold email addresses for players who choose that method. The privacy notice must say so.
- **One-way door:** the address as the account's subject. A player who loses the address needs another login on the account.

## Before switching on

| Method | Needs                                                                                                                                                                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple  | Apple Developer Program ($99 a year); an App ID, a Services ID with return URL `<PUBLIC_ORIGIN>/api/v1/auth/apple/callback`, and a key; `APPLE_*` set. Apple's guide says web sign-in belongs to an existing app, so check this when enrolling |
| Email  | Our own domain, verified in Brevo with SPF and DKIM; open and click tracking off; `BREVO_API_KEY` and `EMAIL_FROM` set; a data processing agreement                                                                                            |

## Sources (read 2026-12-22)

- Better Auth: [guests](https://better-auth.com/docs/plugins/anonymous), [email codes](https://better-auth.com/docs/plugins/email-otp), and the published 1.7.31 package
- Apple: [sign-in on other platforms](https://developer.apple.com/documentation/signinwithapple/incorporating-sign-in-with-apple-into-other-platforms), [client secret](https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret), [set-up](https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple), [TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple), [programme fee](https://developer.apple.com/programs/)
- Email: [Brevo](https://www.brevo.com/features/email-api/), [Resend regions](https://resend.com/docs/dashboard/domains/regions), [links and codes compared](https://www.corbado.com/blog/magic-link-vs-email-otp)

# ADR-0042: Facebook sign-in

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0022](0022-more-ways-to-sign-in.md) §1, which had left Facebook out

## Context

ADR-0022 turned Facebook down: one more button, for few extra players. The owner has now chosen it, along with switching on the email code.

## Decision

1. **Same flow as Google** (`oidc.ts`, with `state`, `nonce` and PKCE), in `facebook.ts`. No Facebook SDK or script on the page, so Facebook learns nothing about a player who doesn't press the button.
2. **Scope `openid` only.** Facebook's ID token may carry a name and picture. We read the user id, which is only for our app, and drop the rest. No email permission. More than `public_profile` and `email` would need Meta's app review.
3. **Off until `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET` are set.** Until then the button isn't shown. It never says "coming later", unlike Apple and email.
4. **`#_=_`.** Facebook ends the address it returns to with this, and the browser carries it on to our page. `readArrival` takes it off before the router reads the address.
5. **The version is fixed** (`v26.0`) in `facebook.ts`. Meta retires versions, so it needs moving on now and then.

## Consequences

- Migration 0042: `account.provider` accepts `facebook`.
- Meta asks for a way to delete data. Players delete everything themselves in Settings, and `/privacy` explains it, so that page is the "data deletion instructions" address.
- Facebook accounts are for people aged 13 and over. Younger players still have guest play and the other ways.
- Facebook doesn't allow sign-in inside other Android apps' built-in browsers. Google doesn't either. The email code is the way in there.

## Not verified

Built against a stand-in for Facebook. Its web documentation doesn't state the token's issuer; `https://www.facebook.com` is what the Better Auth library (1.7.32) expects. If it differs, sign-in fails safely with "ID token from another issuer" in the log. Sign in once with a real account before telling players.

## Before switching on

A Meta developer app with Facebook Login, the return address `<PUBLIC_ORIGIN>/api/v1/auth/facebook/callback`, `public_profile` at Advanced Access, and the app published. Meta may ask to verify the business.

## Sources (read 2026-12-30)

- Meta: [code flow with PKCE](https://developers.facebook.com/documentation/facebook-login/guides/advanced/oidc-token), [manual flow](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow), [app review](https://developers.facebook.com/documentation/facebook-login/guides/permissions/review), [access levels](https://developers.facebook.com/documentation/development/graph-api/overview/access-levels), [embedded browsers](https://developers.facebook.com/blog/post/2021/06/28/deprecating-support-fb-login-authentication-android-embedded-browsers/)

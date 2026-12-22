# ADR-0021: Vercel Web Analytics

Status: Proposed · Date: 2026-12-22 · Related: [ADR-0009](0009-guest-identity-and-sessions.md) §7 (cookieless analytics, export and deletion), [ADR-0016](0016-hosting-vendor.md) (Vercel hosts the SPA)

## Context

The SPA is served from Vercel. Vercel Web Analytics counts page views and web vitals without cookies. It needs the `@vercel/analytics` package, which makes it a new runtime dependency.

The package reports the address of each page. Some addresses belong to a player: `/play/<roundId>/results` carries a round id, and a return from sign-in carries `?signin=`. A round id is in the player's export and is deleted with the player (ADR-0009 §7), so it must not end up in a third party's logs.

## Decision

- **Use Vercel Web Analytics**, through `<Analytics />` in `main.tsx`. Page views and web vitals only. No custom events, no player id, no cookie.
- **Report the route, not the ids.** `beforeSend` (`src/app/analytics.ts`) drops the query and fragment and replaces a round id with `:id` (`/play/:id/results/:startedAt`). Dates in `/daily/<date>/summary` stay: they are public.
- **Only in builds made on Vercel.** `vite.config.ts` defines `ANALYTICS` from `VERCEL=1`. Elsewhere (local, CI, e2e) the component and the package are left out of the bundle, because there is no `/_vercel/insights` script there and the missing file would be a console error in every route smoke test.
- **Switched on per project in the Vercel dashboard.** Until it is, the script loads and reports nothing. Enable it for production; for staging only when wanted.
- **No CSP change.** The script and its reports are same-origin (`script-src 'self'`, `connect-src 'self'`).

## Consequences

- One small script request on first load (about 1 KB gzipped).
- Page-level numbers only. Behaviour inside a round (difficulty chosen, abandonment) is not visible and would need its own ADR, with the same privacy rule.
- The privacy notice names Vercel Web Analytics (`/privacy`, ADR-0023).
- A new route that puts an id in the path must be added to `analyticsUrl` and its test.

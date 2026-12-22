# ADR-0023: Error tracking, alerts and the privacy notice

Status: Proposed · Date: 2026-12-22 · Implements: [ADR-0008](0008-backend-architecture.md) §5 (error tracking left open), plan M8 (alerts, privacy notice) · Related: [ADR-0009](0009-guest-identity-and-sessions.md) §7 (EU residency, what is stored), [ADR-0021](0021-web-analytics.md)

## Context

The API logged errors, but nobody was told about them, and browser errors were lost. The app had no privacy notice, terms or contact address. One person runs it, so one tool that sends email is worth more than a full monitoring stack.

## Decision

### 1. Vendor: Sentry, EU region

- One service covers errors, alerts and an uptime check. The free plan (read 2026-12-22) has 5,000 errors a month, one user, one uptime monitor, email alerts and a 30-day look-back.
- **The organisation must be created in the EU region.** It can't be moved later. The API refuses a DSN of any other region, and the site's CSP allows `*.ingest.de.sentry.io` only. Account data, settings and DSN keys stay in the US whatever the region; error events don't.
- Off unless `SENTRY_DSN` (API) and `VITE_SENTRY_DSN` (site, at build) are set. Everything is in the log either way.

Traces and metrics (OpenTelemetry) stay open. The alerts below cover what is needed at this size.

### 2. What is sent

| From    | Sent                                                                  | Never sent                                                                 |
| ------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| API     | Error, stack, SQL text, route pattern, request id, commit             | Bound SQL values, player id, IP address, cookies, headers, bodies, queries |
| Browser | Error, stack, route with ids replaced (as analytics), browser, commit | Player id, cookies, storage, clicks, typed text, referrer                  |

- drizzle writes bound values into its error messages. `withoutParams` cuts them off before sending.
- The browser's connection to Sentry shows it the player's IP address. We tell the SDK not to infer it, and the project settings (`docs/alerts.md`) turn storing it off in the project too. Sentry still keeps the country it worked out from the address, so the notice says so.
- The same API error is sent once in 10 minutes, and a page sends at most 10, so an outage can't use up the month.
- Refused requests (4xx), job retries, lost connections, browser extensions and chunks missing after a deploy are not reported.

### 3. Alerts

| Condition                  | How                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Down                       | Sentry's uptime monitor on the API's `/readyz`, which fails when the database is unreachable or behind on migrations                                      |
| Server errors              | Every 5xx, failed background pass, job out of attempts, and crash is an issue                                                                             |
| Slow answers               | p95 of `/api/v1` over 10 minutes ≥ `ALERT_SLOW_P95_MS` (500), with at least 30 requests. Looser than the ADR-0008 target of 150 ms, so it means a problem |
| Daily schedule running out | Daily job `content.daily_horizon`: fewer than `ALERT_MIN_DAILY_DAYS` (14) complete Dailies in a row after today                                           |

Set-up and what to do about each: [docs/alerts.md](../alerts.md).

### 4. Libraries

- **API: `@sentry/core`, not `@sentry/node`.** The Node SDK patches module loading, http and pg for tracing, collects request data by default, and brings about 30 MB of packages. We need to send an error. Sentry calls core's exports internal, so its version is pinned exactly; only `platform/reporter.ts` uses it.
- **Site: `@sentry/browser`**, fetched only when there is an error to send (22 KB gzipped, in its own chunk). A normal visit downloads none of it. The cost is no trail of what happened before the error.

### 5. Privacy notice and terms

- `/privacy` and `/terms`, linked from the footer of every page except the round itself. The notice covers what UK GDPR Article 13 asks for, plus the right to complain to us first, in force since 19 June 2026.
- It describes what the code does. Changing what is collected, who gets it or how long it is kept changes the page and `LEGAL_UPDATED` (`src/app/operator.ts`).
- It already covers sign-in with Apple and by email (ADR-0022), worded so that it is true before they are on.
- A build in local mode shows a shorter notice, because nothing leaves the device.
- `OPERATOR` holds the name and contact address. While it is null the pages say the details are to come. **It must be set before launch.**

## Consequences

- Two new runtime dependencies.
- Browser stacks point into minified code, because source maps aren't uploaded. That needs a Sentry token in the Vercel build; add it if the stacks prove hard to read.
- Latency is measured per instance, from the API's own clock. It doesn't include Vercel or the network.
- **For a legal adviser before launch:** lawful bases, transfers to US companies and their contracts, children, and whether counting visits and error reports need an opt-out in the app.

## Sources (read 2026-12-22)

- Sentry: [pricing](https://sentry.io/pricing.md), [data location](https://docs.sentry.io/organization/data-storage-location/), [data collected](https://docs.sentry.io/platforms/javascript/data-management/data-collected/), [uptime monitoring](https://docs.sentry.io/product/monitors-and-alerts/monitors/uptime-monitoring/)
- ICO: [what privacy information to provide](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide), [data protection complaints](https://ico.org.uk/for-organisations/how-to-deal-with-data-protection-complaints/how-do-we-prepare-to-handle-data-protection-complaints)
- [Vercel Web Analytics privacy](https://vercel.com/docs/analytics/privacy-policy.md), [Render log retention](https://render.com/docs/logging.md) (7 days on Hobby, 14 on Pro, 30 on Scale)

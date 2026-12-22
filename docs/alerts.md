# Alerts: set-up and what to do

Why it works this way: [ADR-0023](adr/0023-error-tracking-alerts-and-privacy-notice.md). Until the steps below are done, errors are only in the logs and nobody is told.

## Already set up in Sentry (22 December 2026)

Organisation `top10trivia`, EU region, with:

- Two projects, `trivia-api` and `trivia-web`. Neither stores IP addresses, only the country Sentry works out from them.
- An email for each new problem, one that comes back after being resolved, and any raised to high priority.
- A downtime check on the staging API's `/readyz` every 5 minutes. It takes 3 failures in a row, so about 15 minutes, to raise an issue. The free plan has one check, so move it to production at launch.

A test error from each app, run locally, reached its project.

## Still to do (once, about 5 minutes)

Do this after the code is merged. The DSNs are in each project's settings in Sentry, under Client Keys.

1. **Render** → `trivia-api-staging` → Environment: add `SENTRY_DSN` with the `trivia-api` DSN. Saving redeploys.
2. **Vercel** → the staging project → Settings → Environment Variables: add `VITE_SENTRY_DSN` with the `trivia-web` DSN, and `VITE_DEPLOY_ENV` = `staging`. Redeploy, because both are read at build time.

Production uses the same two projects, with `DEPLOY_ENV` and `VITE_DEPLOY_ENV` set to `production`.

**Check it works:** in Render, set `ALERT_SLOW_P95_MS` to `1`, then play three rounds on staging within ten minutes. "The API is answering slowly" should reach your inbox within about ten minutes. Then set it back to `500` and resolve the issue in Sentry.

## When one arrives

Sentry emails when a problem is new or comes back after you mark it resolved. **Resolve an issue once it is fixed**, or you won't hear about it the next time.

| Alert                                                                  | First steps                                                                                                                                                                                                                |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uptime: `/readyz` failing                                              | Open Render: is the service running, and did a deploy just finish? Roll back a bad deploy. If the service is up, check the database's status. The log says which: `database unreachable` or `migrations behind this build` |
| A server error                                                         | The `route` tag says where. Search Render's logs for the `requestId`                                                                                                                                                       |
| `The API is answering slowly`                                          | `p95Ms` and `requests` are on the issue. Look at the database's CPU and connections in Render, then at what was deployed last                                                                                              |
| `The Daily schedule is running out`                                    | `daysAhead` is on the issue. Extend it with `npm run schedule:daily`, then import. In production only approved questions count                                                                                             |
| `League scores are waiting for review`, `The bot check is not working` | See [docs/bots.md](bots.md)                                                                                                                                                                                                |
| A browser error                                                        | The page and browser are on the issue. One browser only often means an old version or an extension                                                                                                                         |

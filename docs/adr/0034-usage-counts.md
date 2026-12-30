# ADR-0034: Daily usage totals, with no player attached

Status: Proposed · Date: 2026-12-26 · Amends: [ADR-0008](0008-backend-architecture.md) §9 (client funnels), [ADR-0021](0021-web-analytics.md) (page views only) · Related: [ADR-0009](0009-guest-identity-and-sessions.md) §7 (player data), [ADR-0023](0023-error-tracking-alerts-and-privacy-notice.md) (privacy notice), [ADR-0028](0028-daily-reminders.md) (reminders)

## Context

Saved rounds already answer who comes back, who runs out of time and which questions nobody gets (`npm run report:players`). They can't show what happens outside a round: visits that never start one, whether a shared score brings anyone in, and whether players take up reminders, installing or signing in. ADR-0008 planned a vendor (PostHog) for this. With about 20 players a week, a vendor adds a contract, a data processor and a script for questions a few totals answer. Vercel's custom events need a paid plan.

## Decision

**1. One table of totals.** `usage_count (day, event, detail, count)`, by London day. `POST /api/v1/usage` adds one. The contract (`UsageEvent`) lists every event and what it may carry: a fixed word or a question id. Nothing typed can be sent.

**2. Nobody in it.** The browser sends without its session cookie, and the route passes on only the event. There is no player, session, address or time of day in the row, so it isn't player data (ADR-0009 §7) and is kept for good.

**3. What is counted.**

| Event              | Detail                                                                                                                 | When                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `visit`            | `new` or `returning`, and `share`, `challenge` ([ADR-0036](0036-beat-my-score-links.md)), `reminder`, `app` or `other` | Once per page load, when it is known whether this browser has a player                           |
| `visit_played`     | The same as its visit                                                                                                  | The first round started in that visit                                                            |
| `score_shared`     | `text`, `image`, `challenge`                                                                                           | After sharing, copying or saving worked                                                          |
| `reminder`         | `offered`, `set`, `blocked`, `stopped`                                                                                 | The card is on the page; the player's choice                                                     |
| `install`          | `offered`, `installed`                                                                                                 | The card is on the page; the browser says it was installed (never on iPhone)                     |
| `sign_in`          | `offered`, `google`, `apple`, `email`                                                                                  | The card is on the page; the player picked a way                                                 |
| `achievements`     | `shown`, `opened`                                                                                                      | An earned one was announced; the achievements page was opened ([ADR-0045](0045-achievements.md)) |
| `more_info`        | Question id                                                                                                            | "More info" opened, once per question and page load                                              |
| `question_flagged` | Question id                                                                                                            | "Report a mistake" on the results                                                                |

**4. Where a visit came from.** Shared scores link to `/?from=score` and reminders open `/daily?from=reminder`. The mark says nothing about who shared, and it is taken off the address before the router reads it. Coming back from Google or Apple isn't a new visit.

**5. Opting out.** A box on `/privacy` turns counting off in that browser, Vercel's page views included. Global Privacy Control turns it off too. A question report is still sent, because the player asked for it.

**6. Limits.** `RATE_LIMIT_USAGE_PER_MINUTE` per address (60). An unknown question id adds no row. Someone determined can still inflate a total, so nothing in the game may depend on one.

## Options considered

| Option                           | Why not                                                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| PostHog or Plausible             | Worth another look at hundreds of players a week. Following one visitor through steps would need its own privacy review |
| Vercel custom events             | Paid plan, and kept apart from the rounds the report reads                                                              |
| Events stored with the player id | Answers more, but it is tracking individuals, which the UK exception for statistics doesn't cover                       |

## Consequences

- Totals can't say whether the same person was offered a reminder and turned it on, or whether players who share stay longer.
- A visit is a page load, so one person can be several, and a tab left open for days is one.
- A new event is a change to `UsageEvent`, this table and, if it is a new kind of thing, `/privacy`.

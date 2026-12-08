# Independent review outcomes

Date: 2026-12-08.

## Correctness
- **P1 (fixed, d564399):** storage failure disabled localStorage reads, allowing Daily replay.
- **P2 (fixed, f87ab16):** Roman numeral matching; streak computed from `getAllDaily`; clearing active round; `dateKey` on results next-round.
- **Open P3:**
  - `SET_DRAFT` ignores the deadline.
  - Specs disagree on streaks: implementation counts 1 Daily round per day (decision); brief-critique #11 said 3 (doc updated).
  - Hard-coded 6 in Gameplay/DailySummary.
  - Two-tab stale active round.

## Security
- 0 P0/P1; `npm audit`: 0 vulnerabilities.
- P2 fixed: source URLs restricted to http/https.
- P3 fixed: corrupt backups capped.
- Security headers added in `public/_headers` and `vercel.json`.

## Accessibility (static review; axe e2e passes)
- 2 P1 fixed: question announcement, focus on results. P3s fixed.
- **Open P2:**
  - Locked daily card contrast (opacity .72).
  - Timer 60s announcement gap.

## Performance / SEO
- P1 fixed: lazy routes (150 to 112.8 KB gzip) and SPA fallback.
- **Open P2:** bundle is 112.8 KB gzip against a 100 KB target.
- OG tags, robots, apple icon added.
- Pending a domain: canonical link and absolute OG URLs.

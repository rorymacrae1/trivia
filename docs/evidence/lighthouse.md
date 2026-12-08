# Lighthouse evidence

Date: 2026-12-08. Command: `npm run lhci` (mobile, 3 runs, `vite preview` on port 4327, production build). Assertions: all passed.

| Run | Perf | A11y | Best practices | SEO | LCP (ms) | CLS | TBT (ms) |
|---|---|---|---|---|---|---|---|
| 1 | 98 | 100 | 100 | 100 | 1988 | 0.000 | 0 |
| 2 | 98 | 100 | 100 | 100 | 1970 | 0.000 | 0 |
| 3 | 98 | 100 | 100 | 100 | 1968 | 0.000 | 0 |
| **Median** | 98 | 100 | 100 | 100 | 1970 | 0.000 | 0 |

Thresholds: perf >= 90, a11y >= 95, SEO = 100, LCP <= 2500 ms, CLS <= 0.1.

Full reports are ~0.5 MB each and were not copied; regenerate with `npm run lhci` (output in `.lighthouseci/`).

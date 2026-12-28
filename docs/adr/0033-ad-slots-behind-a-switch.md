# ADR-0033: Ad slots behind a switch

- Status: Proposed (2026-12-24)
- Related: PRD §14 (monetisation), ADR-0009 (no consent wall), ADR-0013 §4 (no third-party scripts), ADR-0019 (`/features`), ADR-0023 (privacy notice)

## Context

The owner wants adverts possible behind a feature flag. Real ones need an approved ad account, a consent pop-up, a looser Content-Security-Policy and a new privacy notice, none of which exist. Where adverts go can be settled first.

## Decision

1. **Two slots, both after the game content:** below the answers on round results, and last on the Daily summary. Between levels of today's Daily there is none, because it would sit beside "Next round". Never on the intro, during a round, or in answer feedback.
2. **The switch is on the server:** `TEST_ADS_ENABLED`, default off, sent as `testAds` in `GET /api/v1/features`. Changing it needs an API restart, not a new web build.
3. **It shows a sample only.** The box is drawn by the app: no outside script, request, cookie or data. Config refuses it in production unless `DEPLOY_ENV=staging`.
4. **Not in a round, by construction:** `AdSlot` reads the switch from `AppShell`'s account state. The round screens use `FocusShell`, which doesn't provide it.

## Before real adverts

- An approved ad account on the production domain.
- A consent pop-up, asked when a player first reaches a slot, and a recorded decision on whether children are likely to play.
- A CSP that lets the ad script run, which amends ADR-0013 §4. The network's automatic placement must be off: the app is one page, so a script loaded on results is still there in the next round.
- `/privacy`, which now says we show no adverts, and `LEGAL_UPDATED`.
- A separate setting for the live network, and a rule that spares new players.

## Consequences

- The local build has no server, so it never shows a slot.

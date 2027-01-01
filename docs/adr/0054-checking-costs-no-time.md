# ADR-0054: Checking an answer costs no game time

Status: Proposed · Date: 2027-01-01 · Amends: [ADR-0010](0010-server-authoritative-rounds.md) §3, §3a · Related: [ADR-0052](0052-the-clock-waits-for-the-questions.md)

## Context

Players on a poor connection lost time while their answer said "Checking…". The screen's clock stood still, but the server counts from when the answer **arrives**, and starts the rest from when it **scores** it. The way there, any retries, and the way back came off the round.

## Decision

- **An action may say when it happened** (`at`, on the server's clock as the app estimates it). For `SUBMIT` and `EXPIRE` it is when the answer was locked in, and the send is given back. For `CONTINUE` and `RETRY` it is when the result appeared, and the rest runs from then.
- **At most `CHECK_WAIT_MAX_MS = 15 s` each time** (estimate). Nothing is given for time before the last action or already covered by a rest, and a round's total stays within `PAUSED_MAX_MS`.
- **An answer locked in before the deadline counts** if it arrives within the credited time.
- The app sends `at` only when `RoundView.creditsWaits` says the server takes it, so the two can be deployed in either order.

## Consequences

- `at` is the app's word. Someone who changes the app could claim up to 15 s on each send and each reply. ADR-0010 refused to trust a client time at all; the cap is what makes this acceptable now.
- An answer's recorded time (`atMs`) no longer includes the network, which the fast-answer review (ADR-0024 §3) reads. A false `at` makes answers look faster, so it is more likely to be held.
- A connection lost for longer than the cap still costs the rest of the wait.
- A round can still be closed by the sweeper while a very late last answer is on its way.

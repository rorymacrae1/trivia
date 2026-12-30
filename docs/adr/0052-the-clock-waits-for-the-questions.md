# ADR-0052: The clock waits for the questions

Status: Proposed · Date: 2026-12-30 · Amends: [ADR-0010](0010-server-authoritative-rounds.md) §2, §3a

## Context

A player lost 20 seconds of game time to a round that took 20 seconds to load. The server started the clock when it created the round. The app then fetched the Gameplay screen and asked for the questions again, and each lost reply waited out a 10 second limit. Of 178 rounds since 25 December nearly all lost less than a second, but two lost 20 seconds or more. Rory chose to make loading free, for up to 30 seconds.

## Decision

- **The server creates a timed round with its clock stopped** (`paused_at = started_at`). The app sends `CONTINUE` once the questions are on screen, and that starts it. This is the rest of ADR-0010 §3a, so any other action starts it too, and a lost `CONTINUE` costs nothing. Relaxed rounds have no clock.
- **The wait is free for at most `START_WAIT_MAX_MS = 30 s`.** After that the clock runs. `paused_at = started_at` tells this wait from a rest after an answer, which keeps its 15 s cap and always starts at least 1 ms later. `RoundView.restMaxMs` carries the cap that applies, and `paused_ms` may reach 135 s.
- **The app uses the questions in the reply to `POST /rounds`**, once and only while they are under 30 s old, instead of asking for them again.
- **Starting and reading a round give up on a silent connection after 6 s**, not 10 s, and the Gameplay screen is fetched while the player reads the rules.

## Consequences

- Someone who works around the app can read the questions for up to 30 s before their clock starts. They could already look answers up, and the cap bounds it.
- A round nobody opens ends up to 30 s later.
- An app version from before this change doesn't send `CONTINUE`: its first action starts the clock and brings up to 30 s back, so for that one round the time shown jumps up.

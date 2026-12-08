# ADR-0005: Answer feedback during a timed round

Status: Accepted (prototype) · Date: 2026-12-07 · Amended 2026-12-08 by [ADR-0006](0006-difficulty-timers-and-skip-return.md): round length depends on difficulty (120 / 90 / 60 s), and skipped questions can be revisited. See "Chip behaviour with revisits".

## Context

The round timer never pauses. Any feedback that blocks input spends the player's time, and 6 questions share 60–120 s depending on difficulty (~10–20 s each). Feedback is also the main source of reward and of trust in the matcher (critique: false positives). The brief lists "Answer feedback" as one of the 10 screens.

## Options

| Option                                                                    | Time cost per round              | Engagement                                   | Trust in matching                      | Complexity |
| ------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------- | -------------------------------------- | ---------- |
| A. Full feedback screen per question (rank + full top 10)                 | High (3–5 s × 6 = 18–30 s, est.) | High                                         | High                                   | Medium     |
| B. No feedback; reveal everything at the end                              | 0                                | Low; the round feels like typing into a void | Low; a typo isn't known until the end  | Low        |
| **C. Brief non-blocking feedback chip + full reveal at the end (chosen)** | ~0                               | High                                         | High; shows the matched canonical name | Medium     |
| D. Brief blocking flash (~1 s) then advance                               | ~6 s                             | High                                         | Medium                                 | Low        |

## Decision

**Option C.** On submit, the **next question appears immediately** and the input keeps focus. A compact feedback chip for the previous answer animates in near the input and stays until the next submit (minimum 1.5 s):

- Ranked: `#7 · Brazil · +7`
- Extra: `#13 · Just outside the top 10 · +0`
- None: `Not in the top 10 · +0`
- Ambiguous: `Too vague — be more specific · +0`
- Skipped: `Skipped`

The full top 10 is **not** revealed mid-round. Round results show, for each question, the player's answer, its rank and points, the full ranked list with values, the methodology, the as-of date, sources and the explanation.

### Chip behaviour with revisits (ADR-0006)

Questions are no longer answered strictly in order, so "the previous question" is ambiguous. The chip always describes **the last action** and names its question:

| Trigger                                                     | Chip                                                                             | Live region                                                   |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Submit on any question (first visit or revisit)             | `Q2 · #7 · Brazil · +7` (same kinds as above, prefixed with the question number) | Same text                                                     |
| Skip / leave via a dot (implicit skip)                      | `Q4 skipped · come back to it`                                                   | Same text                                                     |
| Auto-cycle lands on a skipped question (frontier exhausted) | Previous result chip, unchanged                                                  | "Back to question 2, skipped earlier" (question announcement) |
| Manual return via a dot                                     | No new chip; the previous one stays                                              | "Question 2 of 6, skipped earlier"                            |
| Only one pending question left                              | `Last one: answer it or end the round` (Skip is disabled)                        | Same text, once                                               |

- The minimum display time (1.5 s) and the "replace on next submit" rule are unchanged.
- The chip never shows a result for an answered question again, because answers are locked.
- The progress dots carry the persistent per-question state (hit / miss / skipped / current / todo). The chip is transient.

The "Answer feedback" screen from the brief is implemented as the **feedback chip/state component inside Gameplay** plus the per-question reveal on Round results, not as a separate route.

## Rationale

- No time penalty keeps the per-difficulty time budget honest across players.
- Showing the matched canonical name exposes fuzzy-match errors right away.
- Keeping the full list for the end preserves the "reveal" payoff, and keeps the input focused for fast typists.

## Consequences

- Accessibility: the chip is announced via an `aria-live="polite"` region. The timer announces at 30 s, 10 s and 5 s only (not every second). Motion respects `prefers-reduced-motion`.
- On mobile the chip must not be covered by the on-screen keyboard; the designer places it above the input.
- Answer-level feedback is visible mid-round. This only reveals whether the player's own answer scored, so it doesn't leak other answers.

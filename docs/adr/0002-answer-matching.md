# ADR-0002: Answer matching

Status: Accepted (prototype) · Date: 2026-12-07 · Amended by: [ADR-0025](0025-titles-two-answers-share.md) (a title several answers share), [ADR-0033](0033-suggest-before-scoring.md) (partial names are suggested, never scored)

## Context

Players type answers under time pressure, so typos, accents, articles and abbreviations are common. A false negative ("I typed it right!") is frustrating. A false positive (scoring a wrong answer) breaks trust and is worse, because the player won't report it. Each question has at most ~10 ranked + ~10 extra candidates, so performance doesn't matter. Correctness does.

## Decision

A pure function `matchAnswer(input, question) → MatchResult` in `src/domain/matching/`, with no dependencies.

```ts
type MatchResult =
  | { kind: 'ranked'; rank: number; entry: RankedAnswer; via: 'exact' | 'alias' | 'fuzzy' }
  | { kind: 'extra';  rank: number; entry: ExtraAnswer;  via: ... }   // 0 points, "just outside"
  | { kind: 'ambiguous'; candidates: string[] }                          // 0 points, "be more specific"
  | { kind: 'none' };
```

**1. Normalise** (applied identically to input, canonicals and aliases):
Unicode NFKD → strip combining marks → lowercase → `&` → `and` → replace `-_/.` with spaces → drop other punctuation (including `'`) → collapse whitespace → trim → drop a leading `the|a|an` → token map (`st`→`saint`, `mt`→`mount`, `ft`→`fort`; small, reviewed list). Also derive a **compact key** with all spaces removed, so "spider man" equals "spiderman".

**2. Exact tier:** input normalised or compact key equals a canonical or alias key. This is the only tier for entries with `fuzzy: 'off'`, inputs that are all digits, and any input shorter than 4 characters.

**3. Fuzzy tier:** bounded **Optimal String Alignment** distance (Levenshtein + adjacent transposition), with early exit once the bound is exceeded.

| Normalised length of the shorter of input/target | Max edits |
| ------------------------------------------------ | --------- |
| ≤ 4                                              | 0         |
| 5–8                                              | 1         |
| ≥ 9                                              | 2         |

**False-positive guards**

- **Uniqueness:** accept a fuzzy match only if exactly one entry is within its bound **and** the next-closest entry is at least 2 edits further away. Otherwise return `ambiguous` (if ≥ 2 entries are in range) or `none`.
- **First character must match** for fuzzy matches. This blocks hits like "Dario" → "Mario", where the first letter changes the name.
- **Bound uses the shorter string's length**, so "Austria" (7 characters, max 1 edit) can never fuzzily reach "Australia", which is 2 edits away.
- **No substring or prefix matching.** Partial names such as surnames must be explicit aliases. Otherwise "united" would match every "United …".
- **Number tokens must match exactly**: "Rocky 2" ≠ "Rocky 3", "1984" ≠ "1985". If any digit run differs, the fuzzy tier is skipped.
- **Extra answers** (rank 11+) go through the same pipeline, so a near-miss on #11 can't be fuzzily promoted into a ranked entry.
- **Content-lint** ([ADR-0001](0001-question-data-schema.md)) rejects alias collisions and forces `fuzzy: 'off'` on confusable pairs at authoring time.
- **Feedback shows the canonical name** that was matched ("Matched: Democratic Republic of the Congo"), so a wrong fuzzy hit is visible and reportable.

Tests are table-driven, and every question in the bank can carry an optional `matchingFixtures: { accept: string[]; reject: string[] }` that runs in CI. Every reported false positive becomes a fixture.

## Options considered

| Option                                                  | False positives                                          | False negatives | Cost                                      |
| ------------------------------------------------------- | -------------------------------------------------------- | --------------- | ----------------------------------------- |
| Exact + aliases only                                    | Lowest                                                   | High (typos)    | Trivial                                   |
| **Normalise + aliases + bounded OSA + guards (chosen)** | Low, guarded                                             | Low             | ~100 LOC, fully tested                    |
| Unbounded similarity score (Jaro-Winkler / ratio ≥ 0.8) | Medium; thresholds behave unpredictably on short strings | Low             | Small library                             |
| Phonetic (Metaphone)                                    | High for names                                           | Low             | Language-specific, opaque                 |
| Server/LLM judging                                      | Low                                                      | Low             | Needs a backend and latency; out of scope |

## Consequences

- Matching quality depends on how well aliases are authored. This is the main ongoing content cost.
- **Deliberate exception to "abbreviations via curated aliases only" (PRD v1.1):** the generic token expansions `st`→`saint`, `mt`→`mount`, `ft`→`fort` stay in normalisation. Decided by the delivery lead as a small, conservative list applied identically to input, canonicals and aliases. Answer-specific abbreviations ("DRC", "NYC") still need curated aliases, and no further automatic expansions are added without an ADR.
- English-centric normalisation. Localisation would need per-locale token maps.
- Identical logic can run server-side later, because it's pure TS that can be shared with a Node API.

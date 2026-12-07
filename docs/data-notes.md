# Data notes: seed questions

All 10 are `draft`, `lastVerifiedOn: null`. Source `accessedOn` is a placeholder; no URL was opened. Written from memory.

## Uncertain items
| Question | Concern |
|---|---|
| `geo-us-states-by-total-area` | Areas are rounded from memory; verify against 2010 Census. Order is confident. |
| `geo-highest-mountains-by-elevation` | Only 4 extras (the 14 eight-thousanders end there; ranks 15+ are ambiguous). Heights rounded. |
| `geo-largest-islands-by-area` | Honshu area varies by source (≈226,000 to 228,000). Extras 14-15 (North Island, Luzon vs Cuba/Newfoundland) need checking. |
| `sci-largest-moons-by-diameter` | Rhea vs Oberon differ by about 5 km; confirm against NASA/JPL. |
| `sport-summer-olympic-hosts-1988-2024` | Only 2 extras (LA 2028, Brisbane 2032), under the recommended 5. Earlier hosts have no rank-11+ position. |
| `film-best-picture-winners-2010-2019` | Prompt uses ceremony year, not film year. Confirm UX wording. |
| `hist-first-ten-roman-emperors` | Accession dates for 68-69 AD are approximate; Vespasian is ranked after Vitellius by accession date. |

## Chronology rankings kept
Six questions rank by date or number (presidents, Pixar, Olympics, Roman emperors, Best Picture, elements). No better measurable metric exists for ordering them, so they stay as the plan specified. Pixar could instead use box office if a measurable ranking is preferred.

## Other
- `categoryId` values (`geography`, `science`, `history`, `film`, `sport`) must match `src/data/categories.ts`.
- Bare "Adams" is deliberately not an alias (ambiguous between John and John Quincy).
- `fuzzy: "off"` is set on confusable or number-bearing entries (Toy Story series, Cars, Gasherbrum I/II, Titan).
- No `matchingFixtures` yet.

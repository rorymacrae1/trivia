# Data notes: seed questions

All 18 are `draft`, `lastVerifiedOn: null`. Source `sourceRetrievedOn` is a placeholder; no URL was opened. Written from memory, so treat every figure as unverified.

## Product rule
Every question ranks ONE measurable metric with a stated data year over a pool larger than ten (at least 3 extras). No chronology, no "first N", no date-range winners. Enforced by `src/test/content-lint.test.ts`. See ADR 0001.

## Retired ids (never reuse)
Removed in the 2026-12-08 audit because they ranked by date or order, or were complete sets of ten.

| Retired id | Why | Replacement |
|---|---|---|
| `sci-first-ten-elements-by-atomic-number` | Atomic-number order, a complete set of ten | `sci-largest-solar-system-bodies-by-diameter` |
| `hist-first-ten-us-presidents` | Chronology (inauguration date) | `hist-longest-lived-us-presidents` |
| `film-pixar-first-ten-features` | Chronology (release date) | `film-highest-grossing-films-worldwide` |
| `sport-summer-olympic-hosts-1988-2024` | Chronology, date range | `sport-paris-2024-total-medals-by-country` |
| `hist-first-ten-roman-emperors` | Chronology (accession) | `hist-largest-us-cities-by-population-1900` |
| `film-best-picture-winners-2010-2019` | "Winners from A to B", ceremony-year order | `film-pixar-highest-grossing-films-worldwide` |

Added to reach 6 questions per difficulty: `geo-largest-countries-by-area`, `geo-most-populous-countries`, `sci-most-abundant-elements-in-earths-crust`, `sport-nba-career-points-leaders`, `geo-longest-coastlines-by-country`, `nature-largest-lakes-by-surface-area`, `nature-longest-rivers-by-length`, `sport-mlb-career-home-run-leaders`.

The pinned Daily snapshot in `src/test/progress.test.ts` was regenerated because the bank changed. No Daily has shipped, so no published date moved.

## Retired as too niche (2026-12-22)

198 questions are `retired` in the bank: they stay so that past Dailies and history still resolve, but no new Daily or Unlimited round draws them. Set `approvalStatus` back to `draft` to bring one back.

- **Test:** could a typical UK player name two or three answers they know, or reason them out? If it is only a guess, it is not fun, whatever the clock.
- **Retired:** Eurovision semi-finals and old finals, US TV ratings before 1975, EU regions and household or business survey shares, specialist trade and health tables, foreign box office and book polls, surnames and national heroes of smaller countries, and buildings, towns and lakes few people could name.
- **Kept:** country questions that size, climate or reputation help with, such as the EU countries that spend most on beer or produce the most apples.

## Uncertain items
| Question | Concern |
|---|---|
| `geo-us-states-by-total-area` | Areas rounded from memory; verify against 2010 Census. Order is confident. |
| `geo-largest-countries-by-area` | US vs China order depends on source (Wikipedia sometimes lists China 3rd). Australia, Sudan and Argentina figures vary by source. |
| `geo-most-populous-countries` | India vs China depends on the UN revision. Ranks 10 to 12 (Mexico 128, Ethiopia 126, Japan 123 million) are close. |
| `sci-largest-solar-system-bodies-by-diameter` | Values rounded from memory; order is confident. |
| `hist-longest-lived-us-presidents` | Ages computed from remembered birth and death dates (Carter died Dec 2024). Ranks 3 and 4 (Ford, Reagan) and 12 and 13 (Van Buren, Eisenhower) are within 0.2 years. |
| `film-highest-grossing-films-worldwide` | Ranks 8 to 10 (Inside Out 2, Jurassic World, Lion King 2019) and extras 11 and 12 (Avengers 1.520B vs Furious 7 1.515B) are close. Figures are end-2024 and move with re-releases. |
| `film-pixar-highest-grossing-films-worldwide` | Ranks 3 and 4 (Toy Story 4 / 3), 9 and 10 (Monsters University / Up), and extras 11 and 12 (Incredibles / Ratatouille) are within about $10M. Verify. |
| `sport-paris-2024-total-medals-by-country` | Extras 12 and 13 tie on 20 medals (tie-break: gold, New Zealand ahead of Brazil). Verify extras 14 and 15. |
| `geo-highest-mountains-by-elevation` | Only 4 extras: the 14 eight-thousanders end there, and the next independent peak (Gyachung Kang) would need a methodology change. Heights rounded. |
| `sci-most-abundant-elements-in-earths-crust` | Crustal abundance varies by source (hydrogen especially). Verify ranks 9 to 12 (Ti, H, P, Mn). |
| `hist-largest-us-cities-by-population-1900` | Rounded to thousands from memory. Ranks 13 and 14 (Detroit, Milwaukee) differ by about 400 people. |
| `sport-nba-career-points-leaders` | Kevin Durant's 28,924 and his rank 8 as of end 2023-24 is the least certain. Verify ranks 8 to 10 (Durant, Shaq, Carmelo). |
| `geo-largest-islands-by-area` | Honshu area varies by source (about 226,000 to 228,000). Extras 14-15 (North Island, Luzon vs Cuba/Newfoundland) need checking. |
| `geo-longest-coastlines-by-country` | CIA World Factbook coastline figures from memory; other sources rank differently. |
| `nature-largest-lakes-by-surface-area` | Lake Victoria is 59,947 to 68,800 km² depending on source. Order of the top 10 holds either way. Caspian counted as a lake. |
| `nature-longest-rivers-by-length` | Nile vs Amazon disputed. Ranks 8 to 10 and the extras follow the Wikipedia list; verify Mackenzie, Niger and Brahmaputra. |
| `sport-mlb-career-home-run-leaders` | Ranks 10 to 12 (Frank Robinson, McGwire, Killebrew) from memory. |
| `sci-largest-moons-by-diameter` | Rhea vs Oberon differ by about 5 km; confirm against NASA/JPL. |

## Quality scores

From `npm run report:questions -- --md`. Human items (1, 3, 8, 10) are unreviewed, so the ceiling is 6/10 until `checklist` is filled. Item 6 (aliases) is open where listed.

| Question | Type | Status | Auto /6 | Human /4 | Score | Open items |
|---|---|---|---|---|---|---|
| `geo-us-states-by-total-area` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `geo-largest-countries-by-area` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `sci-largest-solar-system-bodies-by-diameter` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `hist-longest-lived-us-presidents` | objective | draft | 5 | 0 | 5/10 | 1,3,6,8,10 |
| `film-highest-grossing-films-worldwide` | data-dependent | draft | 5 | 0 | 5/10 | 1,3,6,8,10 |
| `sport-paris-2024-total-medals-by-country` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `geo-highest-mountains-by-elevation` | objective | draft | 5 | 0 | 5/10 | 1,3,6,8,10 |
| `geo-most-populous-countries` | data-dependent | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `sci-most-abundant-elements-in-earths-crust` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `hist-largest-us-cities-by-population-1900` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `film-pixar-highest-grossing-films-worldwide` | data-dependent | draft | 5 | 0 | 5/10 | 1,3,6,8,10 |
| `sport-nba-career-points-leaders` | data-dependent | draft | 5 | 0 | 5/10 | 1,3,6,8,10 |
| `geo-largest-islands-by-area` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `sci-largest-moons-by-diameter` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `geo-longest-coastlines-by-country` | data-dependent | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `nature-largest-lakes-by-surface-area` | objective | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `nature-longest-rivers-by-length` | data-dependent | draft | 6 | 0 | 6/10 | 1,3,8,10 |
| `sport-mlb-career-home-run-leaders` | data-dependent | draft | 5 | 0 | 5/10 | 1,3,6,8,10 |

Average 5.7/10 across 18 questions

## Other
- `categoryId` values must match `src/data/categories.ts` (`nature` is used for lakes and rivers).
- Bare "Adams" is deliberately not an alias for presidents (ambiguous between John and John Quincy). `John Adams` has `fuzzy: "off"` because `John Q. Adams` is two edits away.
- `fuzzy: "off"` is set on confusable or number-bearing entries (Toy Story 3 / 4, Inside Out / Inside Out 2, Titan, Gasherbrum I / II).
- No `matchingFixtures` yet.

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

Retired later for the same reason: `tech-most-produced-aircraft` (2026-12-29), mostly wartime and light aircraft. Replaced by `tech-most-delivered-boeing-airbus-jets`, which also takes its 2027-02-03 Easy slot.

## Colleague's review (2026-12-24)

A reviewer went through the bank as it stood on 2026-12-22. Merged into the seed:

- **Difficulty:** 540 labels changed. Easy draws only questions labelled easy (ADR-0032).
- **Retired:** 140 more, so 665 of the original 1,000 stay in play. **Brought back:** `geo-japanese-prefectures-by-population-2025`, `sci-most-doctors-per-person` and `econ-countries-sending-most-remittances-2023`.
- **Category:** `sci-highest-life-expectancy-2023` moved from Science to Geography.
- **Comments:** kept word for word in `checklist.reviewerNote`. They are not an approval.
- **New ideas:** the reviewer's 99 new questions came with a prompt but no answers. `packages/content/question-ideas.json` tracks each one: `sourcedAs` is the question now in the seed (83, batch `ideas-2026-12-24`), `coveredBy` is the question the bank already had (8), and `unsourced` says why no reliable top 10 was found (8). The reviewer's `anthropology` category doesn't exist, so those went into existing categories.
- **Weakest new sources:** `nature-countries-most-wild-lions` (estimates conflict), `lit-harry-potter-most-mentioned-characters` and `lit-lord-of-the-rings-most-mentioned-characters` (fan counts), `nature-most-common-cat-names-uk-2026` (one company's customers), `nature-heaviest-living-reptiles` and `nature-heaviest-penguin-species` (weight ranges overlap, so the order is debatable). `sport-f1-constructors-most-race-starts` relies on Red Bull having raced since the 2026 Italian Grand Prix, when it was level with Tyrrell. `hist-most-populous-empires` uses an archived 2009 Wikipedia table with rough estimates, `nature-heaviest-dinosaurs` one enthusiast ranking, and `hist-best-generals-by-statistics` one analyst's model.
- **Accessibility review:** the 83 new ideas and 45 family questions (batch `family-2026-12-24`) were reworded in plain, short sentences and relabelled: easy if a child of about 8 could name an answer, medium for most people, hard for quiz fans. The labels are one reviewer's judgement, not measured. Seven are `retired`, kept only for the record: `food-best-selling-spirits-brands-2025`, `nature-most-abundant-wild-birds`, `sport-womens-golf-major-titles`, `geo-european-countries-most-multilingual`, `nature-heaviest-dinosaurs`, `nature-most-venomous-snakes` and `hist-most-populous-empires`. That left 786 in play.
- **Everyday questions:** 25 inspired by TV quiz shows (batch `tv-quiz-2026-12-24`) and 19 about everyday life and favourites (batch `fun-2026-12-24`). That makes 830 in play: 192 easy, 269 medium and 369 hard. Most are YouGov polls. Where two answers have the same rounded figure, the order follows YouGov's published list or, for polls, the stronger of the two answer options, and both values are left out.
- **Weakest everyday sources:** `science-most-common-dreams-us-2022` (places 10 and 11 are one point apart, and one adult topic is left out), `technology-most-common-lost-property-london-2026` (year columns read from a PDF without clear headings), and `sport-most-popular-events-uk-2026` and `tv-most-popular-current-programmes-uk-2026` (places 10 to 12 match after rounding).
- **Weakest family sources:** `film-channel-4-greatest-family-films-2005` (places 6 to 10 from a fan copy), `tv-simpsons-characters-most-words` (another count puts Chief Wiggum in the ten) and `food-favourite-crisps-uk-2020` and `food-favourite-biscuits-uk-2020` (one commercial poll each).
- **Follow-ons to the reviewer's list:** 17 more in the same style (batch `colleague-2026-12-24`): countries by letter, farm animals and crops, songs by act, and British favourites. That makes 847 in play: 199 easy, 278 medium and 370 hard. The owner approved them the same day on the same terms as the batch below, so all 17 are `verified`. `music-most-uk-number-one-singles-2026` stands in for the unsourced idea about UK number ones by nationality. Six older questions were reworded after the reviewer's comments, such as "Reword question", "check explainer" and "excludes cathedrals?".
- **Approval of the new questions (2026-12-24):** the owner asked for the new questions to be approved once checked. Claude compared the answers and order of all 165 in play with their sources and set 143 to `verified`, with `verifiedBy` "Claude (AI), approval requested by the owner" and one line each in `packages/content/editorial-log.jsonl`. This is an owner-directed exception to ADR-0014, which says only a person approves, after the review app: no person has checked these line by line. The 17 follow-ons were approved the same way later that day, which makes 160 `verified`. The other 22 stay `draft`: 15 with only Wikipedia as a source, plus `nature-heaviest-whales`, `hist-best-generals-by-statistics`, `hist-countries-most-nuclear-weapons-on-their-soil`, `food-favourite-cuisines-britain`, `tv-blue-peter-longest-serving-presenters`, `nature-heaviest-living-reptiles` and `technology-most-common-lost-property-london-2026` for doubts about the order or the source.
- **Fixed during that check:** Elon Musk removed from `sci-most-famous-inventors-pantheon` (not on Pantheon's inventor list), the United Kingdom added to the near misses of `lit-countries-most-italian-speakers`, the Rams added to those of `sport-super-bowl-most-wins`, and `hist-ww1-deaths-by-country` limited to countries that fought, because neutral Persia may have lost two million people to famine.
- **Level totals:** title-count questions (Super Bowl, Eurovision, tennis and golf majors) put the more recent winner higher when totals are level. The methodology of each question says so, and values are left out.

## Colleague's second list, questions 1101 to 1151 (2026-12-25)

The reviewer sent 51 more ideas, again with a prompt but no answers. `packages/content/question-ideas.json` tracks them with `"batch": "1101-1151"`.

- **Added:** 27, batch `colleague-2026-12-25`, all `draft`: compared with their sources by Claude, not approved by a person. That makes 1,216 questions, 874 in play: 217 easy, 285 medium and 372 hard.
- **Already in the bank:** 9 (`coveredBy`). **Left out:** 15, each with its reason in `unsourced`.
- **Weakest sources:** `tech-best-selling-board-games` (makers' rounded totals, with Cluedo, Battleship and The Game of Life resting on Fun.com alone) and `nature-largest-kinds-of-rodent` (places 9 to 11 are within half a kilogram).
- **University subjects re-sourced:** `sci-most-studied-uk-university-subjects` first used a student site quoting HESA. It now uses the Department for Education's 2023/24 data set of HESA figures. The top 10 and its order did not change, but every count did, and the near misses are now in their real order.
- **Best source chosen at the owner's request:** `food-favourite-curries-uk-2016` uses YouGov, although its poll named only ten curries. `geo-countries-most-ski-resorts` uses the 2026 Vanat report, whose chart has no printed figures. `geo-countries-most-earthquakes-2025` is counted from the USGS catalogue: magnitude 4.5 or more, within 300 km of Natural Earth 1:10m borders, overseas territories left out.
- **Goes out of date:** `hist-shortest-reigning-english-british-monarchs` counts Charles III up to 2026-12-25. He moves up past Mary I in January 2028 and leaves the top 10 in September 2029.
- **The Daily schedule is unchanged.** It already runs to 2027-03-07, so these questions reach the Daily when more days are added.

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

## Music decade questions (2026-12-25)

The owner found single-year music questions too hard. All 50 `music-billboard-year-end-hot-100-YYYY` questions (1975 to 2025, there was never one for 1990) are now `retired`. 16 decade questions (batch `music-decades-2026-12-25`, all `draft`) replace them. There are fewer because each one needs a published ranking of the whole decade.

- **Biggest songs in the US, 1960s to 2010s:** Billboard's own decade lists. The 1960s to 2000s lists count chart weeks up to November 2014. The 2010s list is the decade-end chart from 2019, read from two copies.
- **Biggest acts in the US, 2000s and 2010s:** Billboard's decade charts. For the 2010s, places 13 and 14 were not found, so the near misses are places 11, 12 and 15. Places 11 to 13 for the 2000s come from a forum copy.
- **Most-streamed albums in the UK, 1960s to 2020s:** Official Charts, July 2026. The decade is when the album came out. The streams are all-time.
- **Best-selling singles from the 1970s in the UK:** Official Charts, 2022, counting sales since the 1970s. Wikipedia's list stops at the end of 1979 and has a different order.
- **2020s:** only the albums question, from the same Official Charts series. No reliable ranking of the decade's songs so far was found.
- **Artists count on album questions:** all 14 in play accept the artist as well as the title, and their explainers say so. An artist with several albums in the list counts as the best-placed one, which scores the fewest points, unless an album is named after them (The Beatles, Simon and Garfunkel's Greatest Hits). Cast recordings and many-artist soundtracks have no artist. `packages/content/test/albumArtists.ts` holds the names.
- **Year kept:** questions where the year only dates the figures, such as "Spotify (2026)", are unchanged.

## Owner's questions (2026-12-27 and 2026-12-28)

- **Added:** `nature-animals-most-human-deaths` (`draft`), from Our World in Data's 2026 estimates. Humans, second in the source, are left out. Bites and attacks count together with diseases an animal spreads. The figures are rounded, and lower places are uncertain.
- **Already in the bank:** most common letters (`lit-most-common-letters-in-english-text`) and most common car colours (`technology-most-common-car-colours-britain-2025`).
- **Added:** `food-uk-coffee-shop-chains-most-branches` (`draft`), from British Baker's 2026 report. Greggs (2,739) and Gail's (188) are left out as bakeries, although World Coffee Portal counts Greggs as the UK's largest branded coffee chain. BP's Wild Bean Cafe (310) is left out as a petrol station café.
- **Added:** `hist-highest-us-army-ranks` (`draft`), from army.mil. General of the Army is left out as a wartime rank, which leaves exactly ten officer ranks. Bare "Lieutenant" counts as First Lieutenant.
- **Added:** `nature-largest-dog-breeds-uk-2019` (`draft`), from a 2026 study of UK vet records. The Mastiff comes 11th at 48.8 kg, far below its American Kennel Club range (73 to 104 kg for males). The paper does not explain this; other mastiffs may have been recorded under that name.
- **Added:** `nature-smallest-dog-breeds-by-weight` (`draft`), from American Kennel Club weights read through PetHelpful and an open dataset, because the club's breed pages block automated access. Many breeds share a top weight. The owner chose to split them by height, so `TIES_SETTLED` in `packages/content/src/lint.ts` lets it through the no-ties rule.
- **Added:** `food-uk-best-selling-breakfast-cereals-2026` (`draft`), from The Grocer's Top Products 2026 with NIQ. It ranks sales, not favourites: a 2024 poll of 2,000 people put Crunchy Nut first and had a tie at 10%. The source does not say whether its figures cover the UK or Great Britain.
- **Added:** `nature-longest-snakes` (`draft`), from BBC Wildlife's reliable lengths and Wikipedia. Lengths of giant snakes are disputed, and other lists use unproven reports, such as a 10 m reticulated python. The ReptTraits dataset was checked and not used, because its green anaconda length is only 2.4 m and several top places tie. Two pairs tie at 5.65 m and 4.6 m. The owner chose to put the heavier snake first, so it is in `TIES_SETTLED` too. Captive reports of an Oenpelli python over 5 m are left out as unconfirmed.
- **Added:** `food-fruits-heaviest-world-records-2026` (`draft`), from Guinness World Records pages. The heaviest fruit of all is a pumpkin (1,431.5 kg), left out with other fruits cooked as vegetables. Soursop had a 3.69 kg record that would come eighth, but its page has been taken down. No Guinness weight record was found for papaya, durian or coconut.
- **Added:** `food-vegetables-heaviest-world-records-2026` (`draft`), from Guinness World Records. The pumpkin record was broken twice in October 2026, so check it again before approval. Guinness's turnip page still shows 17.78 kg, but Guinness confirmed a 29 kg turnip in 2021; it is a near miss either way.

## Men's world rankings (2026-12-28)

Five `draft` questions the owner asked for, men's teams only, each on the ranking in force on 28 December 2026. They date quickly, so check them again before approval.

- **Football:** `sport-mens-football-world-ranking-2026`, FIFA's last ranking of 2026 (November). FIFA's own page does not show the points to automated readers, so they come from GiveMeSport, whose order matches FIFA's year-end article. A Sports Illustrated table from 18 November has Morocco fifth, before the ranking was final.
- **Rugby union:** `sport-mens-rugby-union-world-ranking-2026`, after the Nations Championship finals.
- **Rugby league:** `sport-mens-rugby-league-world-ranking-2026`. The Netherlands, Lebanon and Ukraine (10 to 12) all round to 16%. The federation's order is kept and those figures are not shown.
- **Test cricket:** `sport-mens-test-cricket-ranking-2026`. The owner chose Tests over one-day and T20 cricket. Only 12 teams play men's Tests, so it has two near misses and is in `SMALL_POOLS` in `packages/content/src/lint.ts`. One site lists Ireland tenth instead of Zimbabwe, but Ireland has not played the eight Tests needed for a rating.
- **Basketball:** `sport-mens-basketball-world-ranking-2026`, FIBA, 1 December 2026.
- **Olympic hosts:** `sport-countries-hosted-most-olympics` (`draft`), also asked for by the owner. Eight countries tie on two Games, so the owner chose to put the most recent host first and it is in `TIES_SETTLED`. The source's totals include future Games (2028 to 2034), which are taken off here.
- **Men's Olympic 100m medals:** `sport-countries-most-mens-olympic-100m-medals` (`draft`). The owner asked for golds, but only nine countries have won one, so the owner chose to count all medals, with ties going to golds, then silvers, then the latest medal. It is in `TIES_SETTLED`. Counted from the list of medallists, because the totals first read from the source did not match its own list for Jamaica and Great Britain.
- **Biggest marathons:** `sport-largest-marathons-by-finishers-2026` (`draft`), by finishers of the full distance in 2026. No single source ranks them properly, so the totals come from race reports. The order from 10 is the weak spot: Beijing had 32,000 runners and Guangzhou, Shanghai and Wuhan about 30,000 each, but no official finisher totals were found, so they are near misses with no figure. Beijing may well belong in the top 10. Osaka is 30,778, not the 31,970 some sites give (its entry limit) or 32,513 (which adds a 7.2 km race).

## Film stars and Oscars (2026-12-28)

23 `draft` questions the owner asked for.

- **Film stars:** 16 questions, `film-<name>-highest-grossing`, on worldwide box office from The Numbers. The owner also asked for Leonardo DiCaprio, who was already in the bank. The owner agreed that cameos are left out. Lead, supporting and voice parts count, and English dubs of foreign films do not. The Numbers' labels are followed except where a question's methodology says otherwise. Its totals change, and for some older films it only has US takings.
- **Weaker pages:** the only copy of The Numbers' page for Russell Crowe that could be read stops in 2017, so `Thor: Love and Thunder` was added by hand. Emma Stone's and Julia Roberts's copies have no date.
- **Oscars:** 7 questions, `film-oscars-most-nominations-<category>`, up to the 2026 ceremony, from Wikipedia. The owner chose the seven categories and the tie-break: more wins, then the latest nomination. They are in `TIES_SETTLED`. They need updating after each ceremony.

## International goalscorers (2026-12-28)

Six `draft` questions the owner asked for, `sport-top-goalscorers-<country>-men`, from each team's Wikipedia page, checked against 11v11 or the German FA. Ties go to the player who appeared most recently. That tie-break was chosen for the drafts, not by the owner, so confirm it before approval. It leaves Vivian Woodward (England), Ademir (Brazil) and Leopoldo Luque (Argentina) just outside, level on goals with 10th. Sources differ by a goal or two for Brazil and Argentina. Active players' totals need checking again before approval.

## Formula 1 hosts (2026-12-28)

`sport-countries-hosted-most-f1-races` (`draft`), asked for by the owner. Added up from circuit totals, by where the track is, to the end of the 2026 season. There are no ties in the top 11. The United States total includes the 11 Indianapolis 500s from 1950 to 1960. Without them it would be fourth.

## Longest-reigning current monarchs (2026-12-28)

`hist-countries-longest-reigning-current-monarchs` (`draft`). The owner first asked for the oldest monarchies. Sources disagree too much on founding dates (the UK is given as 800, 829, 1707 or 1801), and ranking by date is not allowed, so the owner chose this instead. Check it again whenever a monarch dies or steps down.

## First ten official James Bond films (2026-12-28)

`film-first-ten-official-james-bond-films` (`draft`). The owner asked for this one by name, so it is an exception to the rule against ranking by date (`DATE_ORDER_ALLOWED` in `packages/content/src/lint.ts`). "Official" means made by Eon Productions. Casino Royale (1967) and Never Say Never Again are left out.

## First ten presidents of the USA (2026-12-28)

`hist-first-ten-presidents-of-the-usa` (`draft`). Also asked for by the owner, so it is a second exception (`DATE_ORDER_ALLOWED`). It brings back the idea behind the retired `hist-first-ten-us-presidents` under a new id, because retired ids are never reused. "Adams" alone counts as John Adams (#2) and "Harrison" alone as William Henry Harrison (#9).

## Everyday life (2026-12-29)

20 `draft` questions on cars, shops, work and home life, chosen by the owner from a list of topics. Weak spots to check before approval:

- **Popularity (YouGov):** five questions use YouGov Ratings for July to September 2026. These change every quarter. Many figures are level once rounded, so YouGov's order is kept and level figures are not shown. For car makes, four are level at 55% around 10th place. Tesco Express is counted under Tesco.
- **Polls:** couples' arguments, things that make a home and driving habits also have level figures, and the first two have them around 10th place. The drawer, first dance and house name questions only have a published order, with no figures.
- **Car models on the road:** another site using the same DVLA table gives lower totals for the Mini and Audi A3, which would put the BMW 3 Series 10th instead of the A3.
- **Stolen cars:** What Car? lists the Mercedes C-Class 14th, but its own figure makes it 11th. The near misses follow the figures. Its text also gives the BMW 3 Series 1,319 in one place and 1,249 in its table, and the table is used.
- **Street names:** the count is from 2010. A 2024 count only published its top ten and has Green Lane instead of New Road.
- **Pub names:** the source updates daily. A second count has the same ten in a slightly different order.
- **Lowest-paid jobs:** provisional ONS figures, to be revised in 2027. Coffee shop workers and playworkers have the least exact figures (ONS error of 12% and 20%). Higher-level teaching assistants would come after receptionists, so the near misses stop there.

## TV and nostalgia (2026-12-29)

15 `draft` questions on British TV, comedy and childhood, chosen by the owner from a list of topics. Weak spots to check before approval:

- **Order only:** the TV families, One Show, Gold, school dinners, 1990s and two children's book questions have a published order but no figures.
- **Company surveys:** most of the childhood questions come from surveys run for brands. The school dinners page (SunLife) numbers its list without saying how people voted.
- **Level scores around 10th place:** sweets and game shows. The published order is kept.
- **TV families:** Freeview's own page puts the Goodmans 8th, above two Gogglebox families. Chortle's order is used. Both have the same ten.
- **Most-watched events:** two near misses come from a different table on the same Wikipedia page. It gives two figures for the 2012 closing ceremony (23.20 and 24.46 million), and the lower one is used.
- **Children's books and characters:** the full list of characters was only found on a blog that reprinted the press release. The news report confirms the top three.
- **BBC pay:** the year to March 2026, to be updated each July. The full list comes from Nation.Cymru.

## Owner's list 1152 to 1286 (2027-01-01)

107 `draft` questions from the owner's list, with easy wording for children. What happened to every row is in `packages/content/question-ideas.json` (batch `1152-1286`), apart from 18 rows the list itself marks as retired. Weak spots to check before approval:

- **Order questions:** eight rank by order, not by a measured number: months, Chinese zodiac, The Twelve Days of Christmas, The Very Hungry Caterpillar, Bohemian Rhapsody, the Pan-American Highway, and the first Disney and Pixar films. The owner approved them on 2027-01-01, so they are in `DATE_ORDER_ALLOWED`. The first three only have 12 entries, so they are also in `SMALL_POOLS`. `film-first-ten-pixar-films` brings back a retired idea under a new id. The caterpillar's Saturday foods and the song's words have no figures, only an order.
- **Not opened again:** the order of the months, the words of Bohemian Rhapsody, and the borders and coasts in the Russia, China and Mediterranean questions, are common knowledge. Their Wikipedia links were not opened.
- **Different from the owner's list:** Bayern Munich (Ohlhauser is above Rummenigge, and Brenninger is tenth instead of Élber), snowiest US states (same ten, other years, other order), Juventus (Munerati is a near miss), popes (Roman North Africa is added), lacrosse (the Haudenosaunee are added in third), padel (2024 figures, because the 2025 ones could not be read), African visitors (2025) and Zimbabwe's rhinos.
- **Spotify plays:** 12 questions from Kworb, dated 28 to 31 December 2026. They change daily, but the order is mostly safe. One version of each song counts.
- **Club goalscorers:** totals differ between sources by a goal or two. Omar Sívori of Juventus has 165 or 174. Haaland, Kane, Salah and Lautaro Martínez may still be adding goals. Players level on goals go by fewest games.
- **Level figures at tenth place:** UK number 1 songs and albums, films songs are used in, men's Olympic marathon wins, sports Americans watch, metal bands, padel courts and professional snooker players. The rule used is in each methodology.
- **Weaker sources:** Looney Tunes (a fan blog), songs in films (Far Out, from Tunefind), African visitors (a news site that adds up many sources), sheep per person (a blog using UN data) and South Africans abroad.
- **Counted by computer:** first letters come from the `word-list` 4.1.0 package. Alice in Wonderland was counted from the copy in the `brotli` 3.5.0 crate and Pride and Prejudice from the `janeaustenr` 1.0.0 R package. Both are Project Gutenberg texts, whose own pages were not opened.
- **Polls and rankings (2027-01-02):** 32 of the 104 were first left out for lack of a good source. The owner then asked for polls, American ones included, and for the most sensible source to be used where sources conflict. Each methodology names its source.
- **Open online votes:** Pringles, boy bands and The Hobbit (Ranker), Narnia and James Bond songs (TheTopTens). Voting never closes, so the order drifts.
- **One writer's or website's opinion:** kinds of tea (Mashed), Charlie and the Chocolate Factory (Tssarig), Australian sports (Sportstralia) and snowiest countries (a list with no measurements).
- **Partly from the owner's own list:** the lower places in American trips, Japanese trips, Greek islands, Spanish islands, Canadian sports and Japanese sports. The top places were checked against the source. The rest has no source behind it.
- **Near misses not ranked:** where the source stops at ten, the near misses are other well-known answers in no order. The methodology says so.
- **Question changed to fit the source:** sunshine is by capital city, deserts by the size of countries dry enough to count as desert, ships by fleet size, wrestling by World Championship medals, James Bond songs by votes instead of sales, French trips by plane only, and Chinese trips by May holiday flight bookings.
- **Known gaps:** Puerto Rico, Guadeloupe and Martinique have no matching count in the Caribbean question, Germany and France have none in the Irish one, and Portugal is a near miss in the French one although other rankings put it in the top five.
- **Exactly ten answers (2027-01-02):** `geo-largest-countries-on-the-danube`, `geo-largest-countries-bordering-brazil` and `hist-first-ten-churchill-we-shall-fight` have no near misses. The owner accepts this, so they are in `SMALL_POOLS`. France is sixth for Brazil by the size of all of France, and the area table has no separate figure for French Guiana. For Churchill, "growing confidence" and "growing strength in the air" count as two ways to fight, which makes ten.
- **Nearest things to Earth:** average distances were worked out from orbit sizes, treating orbits as flat circles. Haumea, Makemake and Eris have no figure.

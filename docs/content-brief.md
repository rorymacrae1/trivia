# Content brief: Tengle

Status: draft v1 · 2026-12-07. Source of truth for copy. Builders pull strings from here into `src/`.

## Audience and job

Adults and older teens who like quizzes and want a fast, competitive hit. They play in short sessions on a phone, often once a day. The copy should make a round feel like a challenge with real stakes, then get out of the way.

## Product line

- Tagline: **Six questions. Sixty seconds. One shot at each Top 10.**
- Name: **Tengle** in the app. **Tengle: Top 10 Trivia** where people find it: search results, link previews, the install prompt and store listings.
- Meta title (21): `Tengle: Top 10 Trivia`
- Meta description (148): `Name an item from a ranked Top 10 before the clock runs out. Position is points. Play the daily round or build your own.`

## Voice

Confident, dry, quick. Think sports broadcaster, not game-show host.

| Attribute  | Do                                            | Don't                               |
| ---------- | --------------------------------------------- | ----------------------------------- |
| Confident  | "Locked in." "Nine out of ten places missed." | "Great job!!" "Oops!"               |
| Brisk      | Short sentences. Verbs first.                 | Two sentences where one works       |
| Precise    | Give the number: "7 points", "00:14 left"     | "Some points", "almost out of time" |
| Respectful | Treat a miss as information                   | Jokes at the player's expense       |

Rules:

- Second person, active voice, present tense.
- No exclamation marks.
- No emoji in the UI. The share text is the one exception: a coloured square for each question (see Daily summary).
- No childish language: no "yay", "oops", "whoops", "awesome".
- Numbers as digits. Times as `00:42`. Scores as `34 / 60`.
- Say "Top 10", "round", "position", "points". Don't mix in "level", "stage" or "rank" for the same thing. "Rank" is for the data, "position" for the player.
- Sentence case for all UI text.

## Global labels

| Key              | Copy        |
| ---------------- | ----------- |
| Brand            | Tengle      |
| Nav: Home        | Home        |
| Nav: Daily       | Daily       |
| Nav: Unlimited   | Unlimited   |
| Nav: Stats       | Stats       |
| Nav: How to play | How to play |
| Back             | Back        |
| Close            | Close       |
| Retry            | Try again   |

## Button labels

| Context                        | Label                |
| ------------------------------ | -------------------- |
| Home primary                   | Play today's Daily   |
| Home secondary                 | Play Unlimited       |
| Start round                    | Start round          |
| Submit answer                  | Lock in              |
| Skip                           | Skip                 |
| Next question (after feedback) | Next                 |
| Finish                         | See results          |
| Replay (Unlimited)             | Play again           |
| New setup                      | Change categories    |
| Next Daily round               | Next round: {Medium} |
| Share                          | Share                |
| Copy fallback                  | Copy result          |
| Done copying                   | Copied               |
| View stats                     | View stats           |
| Reset stats                    | Reset stats          |
| Confirm reset                  | Reset everything     |
| Cancel                         | Cancel               |

## Screens

### 1. Home (`/`)

- H1: Six questions. Sixty seconds.
- Subhead: One shot at each Top 10.
- Primary CTA: Play today's Daily
- Daily card, not started: `Daily · {date}` / `3 rounds: Easy, Medium, Hard` / `New questions at midnight.`
- Daily card, in progress: `{n} of 3 rounds done` / `Next up: {Difficulty}`
- Daily card, complete: `Today's Daily is done. {total} / 180.` / link: View summary
- Streak line (if streak ≥ 1): `{n}-day streak`
- Streak line (none): `Finish a Daily to start a streak.`
- Secondary CTA: Play Unlimited
- Footer links: How to play · Stats
- Page title (21): `Tengle: Top 10 Trivia`

### 2. Daily (`/daily`)

- H1: Daily
- Intro: `Same questions for everyone today. Three rounds, one attempt each.`
- Round cards: `Easy` / `Medium` / `Hard`, each with state: `Ready`, `Locked`, or `{score} / 60`.
- Locked helper: `Finish {Previous} first.`
- Time to reset: `Next Daily in {hh:mm:ss}`
- All done: goes to today's summary until the next Daily.
- Page title (14): `Daily · Tengle`

### 3. Unlimited setup (`/unlimited`)

- H1: Unlimited
- Intro: `Pick your categories and difficulty. Play as often as you like.`
- Section labels: `Categories` · `Difficulty`
- Category helper: `Choose at least one.`
- Select-all toggle: `Select all` / `Clear all`
- Difficulty options: `Easy` · `Medium` · `Hard` · `Mixed`
- Summary line: `{n} categories · {difficulty} · 6 questions`
- CTA: Start round
- Error (no category): `Choose at least one category to start.`
- Error (too few questions): `Not enough questions for that mix. Add a category or change difficulty.`
- Page title (18): `Unlimited · Tengle`

### 4. Round intro (`/play/:roundId/intro`)

- Eyebrow: `Daily · Medium` or `Unlimited · Mixed`
- H1: Ready?
- Rules recap (3 lines):
  - `6 questions.`
  - `One 60-second clock for the whole round.`
  - `#10 scores 10 points. #1 scores only 1.`
- Scoring example (a pop-up over the Daily page, once per device, to players with fewer than 3 finished rounds; also `Watch an example` on How to play): `Name one of the first 10 people to walk on the Moon.` answered with #1, #10, #11 and a miss, then `Aim for #10`. Where leagues are on, it ends with Easy, Medium and Hard added together and put on the month's league total: `Join a league and every Daily adds to your total.` · `Your total grows all month. Finish near the top to move up a league.` Buttons: `Skip example` · `Next` · `Watch again` · `Got it`. It must not use a question from the bank
- Note: `The clock starts when you see the first question. It doesn't pause.`
- Countdown (after Start): `First question in…` 3, 2, 1. Button: `Start now` (not "Skip", which means skipping a question). Left out for a resumed round and under reduced motion
- While the round is on its way (it replaces the "1" at once, ADR-0053): `Getting your questions…`. After 4 seconds: `This is taking longer than usual. We're still trying, and you won't lose any game time.` While Cloudflare shows a box: `Tick the box below to start.` A resumed round, whose clock is running: `This is taking longer than usual. We're still trying.`
- CTA: Start round
- Secondary: How to play
- Resumed round: `You left mid-round. {mm:ss} remain.` CTA: `Resume round`

### 5. Gameplay (`/play/:roundId`)

Layout labels:

- Progress: `Question {n} of 6` (below 1024 px the dots show it, and the text is for screen readers only)
- Score: `{score} points` (the number alone below 375 px)
- Timer visible text: `00:42`
- Question prompt: from data, e.g. `Name one of the 10 highest-grossing films of all time worldwide (2024).`
- Rank hint: `rankHint` from data, shown under the prompt, e.g. `Ranked by worldwide box office, highest first. #10 scores 10.` Always visible. See Question wording.
- Input label: `Your answer`
- Input placeholder: `Type an answer`
- Helper: `Position N scores N points.` Mixed adds `One guess per question.`; each level adds its rule (ADR-0020). Below 1024 px these are for screen readers only, except Hard's warning about a miss and `Last one: answer it or end the round.`
- Buttons: Lock in · Skip

Timer milestones (announced politely, not on every second):

- 30 s: `30 seconds left.`
- 10 s: `10 seconds left.`
- 0: `Time's up.`

**Feedback chips** (shown for about 1.5 s, then Next; text also in a live region):

| State        | Chip                    | Detail line                                |
| ------------ | ----------------------- | ------------------------------------------ |
| Ranked hit   | `#{n} · +{n}`           | `Matched: {canonical}`                     |
| #10 hit      | `#10 · +10`             | `Matched: {canonical}`                     |
| Just outside | `Just outside · 0`      | `{canonical} is #{n}. Only 1 to 10 score.` |
| Not in list  | `Not in the Top 10 · 0` | none                                       |
| Ambiguous    | `Be more specific · 0`  | `More than one answer fits "{input}".`     |
| Empty submit | `Nothing entered`       | `Type an answer or skip.`                  |
| Skipped      | `Skipped · 0`           | none                                       |

**Time-expired state**

- Banner: `Time's up.`
- Body (unanswered): `{k} questions unanswered.`
- Body (typed but unsent): `Your last answer wasn't submitted.` Do not score it unless the product decides otherwise (see TODO).
- CTA: See results

### 6. Round results (`/play/:roundId/results`)

- H1: `{score} / 60`
- Subhead by score:
  - 0: `A clean sheet. Next round is yours.`
  - 1 to 19: `Room to climb.`
  - 20 to 39: `Solid round.`
  - 40 to 54: `Sharp.`
  - 55 to 60: `Near perfect.`
- Per-question row: `Q{n} · {prompt}` / `Your answer: {input}` / `Result: #{n}, +{n}` or `Missed`
- Reveal block, per question: `The Top 10` + numbered list with values. Shown only after the answer, never during play.
- Explanation label: `Worth knowing`
- Buttons: Daily: `Next round: {Difficulty}` or `See Daily summary`. Unlimited: `Play again` · `Change categories`
- Page title (22): `Round results · Tengle`

### 7. Daily summary (`/daily/:date/summary`)

- H1: `Daily · {d MMM yyyy}`
- Total: `{total} / 180`
- Row per round: `Easy {s} / 60`
- Streak: `{n}-day streak` / best: `Best: {n} days`
- Buttons: Share · View stats
- Next reset: `Next Daily in {hh:mm:ss}`

**Share** opens a choice of Image or Text ([ADR-0043](adr/0043-one-share-button-and-the-scorecard.md)). Both contain scores and the points for each question only. Never questions, answers, or categories.

```
Tengle, 8 Dec 2026: 65
Top 12% today, 5-day streak

🟪🟦⬛🟧🟨⬛ Easy 23
🟨⬛🟪🟧🟦⬛ Medium 27
🟧🟥🟨🟪⬛⬛ Hard 15

{challenge link, or the site once nobody can play}
```

- One square per question, in question order: ⬛ 0, 🟦 1–3, 🟪 4–6, 🟧 7–9, 🟨 10, 🟥 points a miss cost on Hard.
- The image is the Scorecard: a tile with the points for each question (`packages/domain/src/scorecard.ts`).
- Omit the streak when it is 0, and `today` when the Daily isn't today's. A level that wasn't played says `Hard not played`.
- Page title (22): `Daily summary · Tengle`
- Web Share API title: `Tengle Daily`. Clipboard fallback toast: `Copied to clipboard.`

### 8. Stats (`/stats`)

- H1: Stats
- Tiles: `Rounds played` · `Average score` · `Best round` · `Current streak` · `Longest streak` · `Dailies completed`
- Section: `Score by difficulty` (Easy, Medium, Hard average, out of 60)
- Section: `Best categories` (top 3 by average score)
- Empty: `No rounds yet.` / `Play a round and your numbers appear here.` / CTA: Play today's Daily
- Storage note: `Stats live on this device only.`
- Reset dialog: title `Reset all stats?` / body `This clears your history and streak on this device. It can't be undone.`
- Page title (14): `Stats · Tengle`

### 9. How to play (`/how-to-play`)

- H1: How to play
- Steps:
  1. **Read the prompt.** Each question asks for one item from a ranked Top 10. The line under it says how the list is ranked.
  2. **Type one answer.** You get one guess per question, unless your level gives you a second.
  3. **Position is points.** The further down the Top 10, the more points: #1 scores 1, #10 scores 10. Anything outside scores 0.
  4. **Beat one clock.** 60 seconds covers all six questions. It doesn't pause.
- Callout: `Max score: 60 per round.`
- Section `Typing answers`: `Spelling slips, capitals and accents are fine. Short names must be exact.`
- Section `Daily and Unlimited`: `Daily gives everyone the same three rounds, once. Unlimited lets you pick and replay.`
- CTA: Play today's Daily
- Page title (20): `How to play · Tengle`

## Empty and error states

| Situation                            | Heading                 | Body                                                                                   | Action             |
| ------------------------------------ | ----------------------- | -------------------------------------------------------------------------------------- | ------------------ |
| Unknown route                        | Page not found          | `That address doesn't lead anywhere.`                                                  | Go home            |
| Round id not found                   | Round not found         | `This round has expired or doesn't exist.`                                             | Go home            |
| Daily already played                 | Done for today          | `You've played this round. Your score was {s} / 60.`                                   | View summary       |
| No Daily scheduled for date          | No Daily today          | `Today's questions aren't ready. Try Unlimited.`                                       | Play Unlimited     |
| Questions fail to load               | Couldn't load questions | `Check your connection and try again.`                                                 | Try again          |
| Corrupt saved data                   | Saved data reset        | `Some saved data was unreadable, so we reset it. Your other stats are safe.`           | Continue           |
| Storage blocked (private mode)       | Progress won't be saved | `Your browser is blocking storage. You can play, but stats and streaks won't persist.` | Continue anyway    |
| Share unsupported, clipboard blocked | Couldn't share          | `Select the text below and copy it.`                                                   | Show text field    |
| Reload after timer expired           | Round over              | `Time ran out while you were away.`                                                    | See results        |
| No stats yet                         | No rounds yet           | `Play a round and your numbers appear here.`                                           | Play today's Daily |

## ARIA and alt text

| Element                     | Text                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Timer (visual ring)         | `aria-hidden="true"`; text `00:42` is read via a labelled `role="timer"` with `aria-label="Time remaining"` |
| Timer announcements         | Polite live region: `30 seconds left.` · `10 seconds left.` · `Time's up.`                                  |
| Feedback chip               | `role="status"` / `aria-live="polite"`, text identical to visible chip plus detail line                     |
| Answer input                | `aria-label="Your answer"`, `aria-describedby` the helper line                                              |
| Lock in button              | Visible label; `aria-keyshortcuts="Enter"`                                                                  |
| Skip button                 | Visible label only                                                                                          |
| Progress                    | `aria-label="Question 3 of 6"` on the progress element                                                      |
| Score                       | `aria-label="Score: 14 points"`                                                                             |
| Rank badge                  | `aria-label="Position 7"`                                                                                   |
| Results list                | Ordered list; each item `Position 7: Nevada, 110,572 square miles`                                          |
| Missed row                  | `Question 3: missed`                                                                                        |
| Category toggle             | Native checkbox with visible label; group labelled `Categories`                                             |
| Difficulty group            | `role="radiogroup"` labelled `Difficulty`                                                                   |
| Streak flame icon (if used) | `aria-hidden="true"`; text carries meaning                                                                  |
| Brand logo                  | `alt="Tengle"` when it links home, otherwise empty `alt=""`                                                 |
| Share button status         | Live region: `Copied to clipboard.`                                                                         |
| Dialogs                     | `aria-labelledby` the heading; focus returns to the trigger on close                                        |
| Decorative illustrations    | `alt=""`                                                                                                    |
| Reduced motion              | Replace reveal animations with an instant state change                                                      |

## Question wording

Every question is a single-answer prompt plus a required `rankHint` line under it. Every question is a genuine Top 10 of ONE measurable metric (area, height, population, box office, medals, length, points) with the metric and data year stated, over a pool larger than ten (at least 3 extras, aim for 5+).

Banned: rankings by release date, year or any chronology; "winners of X from year A to B"; complete sets or lists of exactly ten; anything where rank is arbitrary. Ranking films by a measure such as worldwide box office is fine.

Templates:

- Prompt: `Name one of the 10 {largest / highest / longest / most ...} {things}.`
- `rankHint`: `Ranked by {metric}, {direction} first. #10 scores 10.` It always names the metric and direction, never a date order. Example: `Ranked by total area, largest first. #10 scores 10.`

| Do                                                                                     | Don't                                                               |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `Name one of the 10 highest-grossing Pixar films worldwide.`                           | `Name Pixar's first 10 feature films.` (chronology, a set of ten)   |
| State the metric and direction in `rankHint`.                                          | Reveal which answer is #10, or hint at it ("the smallest of them"). |
| Ask for one answer.                                                                    | Use list phrasing: "list", "in order", "all of", "top 10 of".       |
| End the prompt with a full stop, in one sentence.                                      | Use a year range ("2010 to 2019") or "first N" in the prompt.       |
| Put the data year in the prompt and in `ranking.rankingEffectiveDate` and methodology. | Leave the metric or year out of the methodology.                    |

### Quality bar

Each question scores /10 (see the ADR-0001 addendum): clear prompt, defined methodology, ten verified answers, primary sources, a ranking date, aliases, no ties, right difficulty, prompt of at most 110 characters (answerable in 10 to 20 s), and an interesting reveal. Every question has a `contentType`: `objective` (preferred) or `data-dependent` (needs a dated methodology and source). Subjective rankings (best, greatest, most influential) are not used. Run `npm run report:questions` for the current scores.

## Seed questions

18 draft questions in `src/data/questions.seed.json`, written to the ADR-0001 schema: 6 per difficulty so Unlimited and each Daily round can be filled. The first 10-question seed broke the Top 10 rule in six places. Those ids are retired, never reused: `sci-first-ten-elements-by-atomic-number`, `hist-first-ten-us-presidents`, `film-pixar-first-ten-features`, `sport-summer-olympic-hosts-1988-2024`, `hist-first-ten-roman-emperors`, `film-best-picture-winners-2010-2019`.

Coverage:

| Id                                          | Category  | Difficulty | Metric (data year)          | `rankHint`                                                       |
| ------------------------------------------- | --------- | ---------- | --------------------------- | ---------------------------------------------------------------- |
| geo-us-states-by-total-area                 | geography | easy       | Total area (2010)           | Ranked by total area, largest first. #10 scores 10.              |
| geo-largest-countries-by-area               | geography | easy       | Total area (2024)           | Ranked by total area, largest first. #10 scores 10.              |
| sci-largest-solar-system-bodies-by-diameter | science   | easy       | Mean diameter (2024)        | Ranked by mean diameter, largest first. #10 scores 10.           |
| hist-longest-lived-us-presidents            | history   | easy       | Age at death (2024)         | Ranked by age at death, oldest first. #10 scores 10.             |
| film-highest-grossing-films-worldwide       | film      | easy       | Worldwide box office (2024) | Ranked by worldwide box office, highest first. #10 scores 10.    |
| sport-paris-2024-total-medals-by-country    | sport     | easy       | Total medals won (2024)     | Ranked by total medals won, most first. #10 scores 10.           |
| geo-highest-mountains-by-elevation          | geography | medium     | Elevation (2020)            | Ranked by elevation, highest first. #10 scores 10.               |
| geo-most-populous-countries                 | geography | medium     | Population (2023)           | Ranked by population, largest first. #10 scores 10.              |
| sci-most-abundant-elements-in-earths-crust  | science   | medium     | Crustal abundance (2024)    | Ranked by crustal abundance, most abundant first. #10 scores 10. |
| hist-largest-us-cities-by-population-1900   | history   | medium     | Population (1900)           | Ranked by 1900 population, largest first. #10 scores 10.         |
| film-pixar-highest-grossing-films-worldwide | film      | medium     | Worldwide box office (2024) | Ranked by worldwide box office, highest first. #10 scores 10.    |
| sport-nba-career-points-leaders             | sport     | medium     | Career points (2024)        | Ranked by career points, most first. #10 scores 10.              |
| geo-largest-islands-by-area                 | geography | hard       | Island area (2024)          | Ranked by island area, largest first. #10 scores 10.             |
| geo-longest-coastlines-by-country           | geography | hard       | Coastline length (2024)     | Ranked by coastline length, longest first. #10 scores 10.        |
| sci-largest-moons-by-diameter               | science   | hard       | Mean diameter (2024)        | Ranked by mean diameter, largest first. #10 scores 10.           |
| nature-largest-lakes-by-surface-area        | nature    | hard       | Surface area (2024)         | Ranked by surface area, largest first. #10 scores 10.            |
| nature-longest-rivers-by-length             | nature    | hard       | River length (2024)         | Ranked by length, longest first. #10 scores 10.                  |
| sport-mlb-career-home-run-leaders           | sport     | hard       | Career home runs (2024)     | Ranked by career home runs, most first. #10 scores 10.           |

All values are rounded and unverified. See `docs/data-notes.md` for the uncertain items.

## TODO for the user

1. **Seed file is written.** `src/data/questions.seed.json` has 18 draft questions. Everything in it is unverified and still needs a human fact-check.
2. **`unverified` is not in ADR-0001.** The schema allows `draft | verified | needs-review | retired`. The seed uses `draft`. Decide whether to add `unverified` by ADR.
3. **`lastVerifiedOn` is `null`.** I wrote every question from memory and have not checked it against a source. A date would claim a check that didn't happen. Each source has `accessedOn: 2026-12-07` as a placeholder for the same reason.
4. **Category ids** `geography`, `science`, `history`, `film`, `sport`, `nature` match `src/data/categories.ts`.
5. **Check every source URL.** All are Wikipedia, NASA, UN or CIA pages I believe exist. I haven't opened them.
6. **Higher-risk questions:** see the uncertain-items table in `docs/data-notes.md`.
7. **Ranking rule:** every question must rank by a measured metric. Chronology is banned and content-lint enforces it.
8. **Share link:** add the production URL to the share text.
9. **Expired-while-typing rule:** decide whether the unsent input is scored. ADR-0005 wasn't read for this draft, so check the feedback chip copy against it.
10. **Streak and daily reset time:** the copy says midnight. Confirm midnight local time against ADR-0003.

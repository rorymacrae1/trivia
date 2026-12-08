# Content brief: Top 10 Trivia

Status: draft v1 · 2026-12-07. Source of truth for copy. Builders pull strings from here into `src/`.

## Audience and job

Adults and older teens who like quizzes and want a fast, competitive hit. They play in short sessions on a phone, often once a day. The copy should make a round feel like a challenge with real stakes, then get out of the way.

## Product line

- Tagline: **Six questions. Sixty seconds. One shot at each Top 10.**
- Meta title (57): `Top 10 Trivia: six questions, sixty seconds`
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
- No emoji in the UI. The share text uses plain glyphs only (see Daily summary).
- No childish language: no "yay", "oops", "whoops", "awesome".
- Numbers as digits. Times as `00:42`. Scores as `34 / 60`.
- Say "Top 10", "round", "position", "points". Don't mix in "level", "stage" or "rank" for the same thing. "Rank" is for the data, "position" for the player.
- Sentence case for all UI text.

## Global labels

| Key              | Copy          |
| ---------------- | ------------- |
| Brand            | Top 10 Trivia |
| Nav: Home        | Home          |
| Nav: Daily       | Daily         |
| Nav: Unlimited   | Unlimited     |
| Nav: Stats       | Stats         |
| Nav: How to play | How to play   |
| Back             | Back          |
| Close            | Close         |
| Retry            | Try again     |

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
| Share                          | Share result         |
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
- Page title (45): `Top 10 Trivia: six questions, sixty seconds`

### 2. Daily (`/daily`)

- H1: Daily
- Intro: `Same questions for everyone today. Three rounds, one attempt each.`
- Round cards: `Easy` / `Medium` / `Hard`, each with state: `Ready`, `Locked`, or `{score} / 60`.
- Locked helper: `Finish {Previous} first.`
- Time to reset: `Next Daily in {hh:mm:ss}`
- All done banner: `All three rounds complete. Come back tomorrow.`
- Page title (23): `Daily · Top 10 Trivia`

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
- Page title (28): `Unlimited · Top 10 Trivia`

### 4. Round intro (`/play/:roundId/intro`)

- Eyebrow: `Daily · Medium` or `Unlimited · Mixed`
- H1: Ready?
- Rules recap (3 lines):
  - `6 questions.`
  - `One 60-second clock for the whole round.`
  - `Position in the Top 10 is your points.`
- Note: `The clock starts when you press Start. It doesn't pause.`
- CTA: Start round
- Secondary: How to play
- Resumed round: `You left mid-round. {mm:ss} remain.` CTA: `Resume round`

### 5. Gameplay (`/play/:roundId`)

Layout labels:

- Progress: `Question {n} of 6`
- Score: `{score} points`
- Timer visible text: `00:42`
- Question prompt: from data, e.g. `Name one of Pixar's first 10 feature films.`
- Rank hint: `rankHint` from data, shown under the prompt, e.g. `Ranked by release date. The later it came out, the more it scores.` Always visible. See Question wording.
- Input label: `Your answer`
- Input placeholder: `Type an answer`
- Helper: `One guess per question. Position N scores N points.`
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
- Page title (31): `Round results · Top 10 Trivia`

### 7. Daily summary (`/daily/:date/summary`)

- H1: `Daily · {d MMM yyyy}`
- Total: `{total} / 180`
- Row per round: `Easy {s} / 60`
- Streak: `{n}-day streak` / best: `Best: {n} days`
- Buttons: Share result · View stats
- Next reset: `Next Daily in {hh:mm:ss}`

**Share text format.** Contains scores and hit pattern only. Never questions, answers, or categories.

```
Top 10 Trivia · Daily · 7 Dec 2026
Total 84 / 180 · 5-day streak

Easy    41 / 60   ▮▮▯▮▮▯
Medium  28 / 60   ▮▯▯▮▯▮
Hard    15 / 60   ▯▯▮▯▯▯

{site URL}
```

- `▮` = scored at least 1 point on that question. `▯` = 0 points. Six glyphs per round, in question order.
- Omit the streak clause when the streak is 0.
- Page title (36): `Daily summary · Top 10 Trivia`
- Web Share API title: `Top 10 Trivia Daily`. Clipboard fallback toast: `Copied to clipboard.`

### 8. Stats (`/stats`)

- H1: Stats
- Tiles: `Rounds played` · `Average score` · `Best round` · `Current streak` · `Longest streak` · `Dailies completed`
- Section: `Score by difficulty` (Easy, Medium, Hard average, out of 60)
- Section: `Best categories` (top 3 by average score)
- Empty: `No rounds yet.` / `Play a round and your numbers appear here.` / CTA: Play today's Daily
- Storage note: `Stats live on this device only.`
- Reset dialog: title `Reset all stats?` / body `This clears your history and streak on this device. It can't be undone.`
- Page title (24): `Stats · Top 10 Trivia`

### 9. How to play (`/how-to-play`)

- H1: How to play
- Steps:
  1. **Read the prompt.** Each question asks for one item from a ranked Top 10. The line under it says how the list is ranked.
  2. **Type one answer.** You get one guess per question.
  3. **Position is points.** An answer at #7 scores 7. #1 scores 1. Anything outside the Top 10 scores 0.
  4. **Beat one clock.** 60 seconds covers all six questions. It doesn't pause.
- Callout: `Max score: 60 per round.`
- Section `Typing answers`: `Spelling slips, capitals and accents are fine. Short names must be exact.`
- Section `Daily and Unlimited`: `Daily gives everyone the same three rounds, once. Unlimited lets you pick and replay.`
- CTA: Play today's Daily
- Page title (34): `How to play · Top 10 Trivia`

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
| Brand logo                  | `alt="Top 10 Trivia"` when it links home, otherwise empty `alt=""`                                          |
| Share button status         | Live region: `Copied to clipboard.`                                                                         |
| Dialogs                     | `aria-labelledby` the heading; focus returns to the trigger on close                                        |
| Decorative illustrations    | `alt=""`                                                                                                    |
| Reduced motion              | Replace reveal animations with an instant state change                                                      |

## Question wording

Every question is a single-answer prompt plus a required `rankHint` line under it.

Templates:

- Prompt: `Name one of {the first 10 / the 10 largest ...}.`
- Chronology `rankHint`: `Ranked by release date. The later it came out, the more it scores.` Swap the noun and verb to fit ("took office", "reigned").
- Measured `rankHint`: `Ranked by {metric}, {direction}. #10 scores 10.` Example: `Ranked by total area, largest first. #10 scores 10.`

| Do                                                | Don't                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| `Name one of Pixar's first 10 feature films.`     | `Name Pixar's first 10 feature films in order.`                     |
| State the metric and direction in `rankHint`.     | Reveal which answer is #10, or hint at it ("the smallest of them"). |
| Ask for one answer.                               | Use list phrasing: "list", "in order", "all of", "top 10 of".       |
| End the prompt with a full stop, in one sentence. | Put the data year or source in the prompt. It belongs in the data.  |

## Seed questions

Ten draft questions are written to the ADR-0001 schema. See the TODO list for where they live.

Coverage:

| Id                                      | Category  | Difficulty | Data year | Prompt                                                       | `rankHint`                                                               |
| --------------------------------------- | --------- | ---------- | --------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| geo-us-states-by-total-area             | geography | easy       | 2010      | Name one of the 10 largest US states.                        | Ranked by total area, largest first. #10 scores 10.                      |
| sci-first-ten-elements-by-atomic-number | science   | easy       | 2024      | Name one of the first 10 chemical elements.                  | Ranked by atomic number, lowest first. #10 scores 10.                    |
| hist-first-ten-us-presidents            | history   | easy       | 1841      | Name one of the first 10 US presidents.                      | Ranked by start of term. The later they took office, the more it scores. |
| film-pixar-first-ten-features           | film      | easy       | 2009      | Name one of Pixar's first 10 feature films.                  | Ranked by release date. The later it came out, the more it scores.       |
| geo-highest-mountains-by-elevation      | geography | medium     | 2020      | Name one of the 10 highest mountains above sea level.        | Ranked by elevation, highest first. #10 scores 10.                       |
| sport-summer-olympic-hosts-1988-2024    | sport     | medium     | 2024      | Name one host city of the Summer Olympics from 1988 to 2024. | Ranked by year hosted. The later the Games, the more it scores.          |
| hist-first-ten-roman-emperors           | history   | medium     | 81 AD     | Name one of the first 10 Roman emperors.                     | Ranked by start of reign. The later they reigned, the more it scores.    |
| film-best-picture-winners-2010-2019     | film      | medium     | 2019      | Name one Best Picture winner from the 2010 to 2019 Oscars.   | Ranked by ceremony year. The later it won, the more it scores.           |
| geo-largest-islands-by-area             | geography | hard       | 2024      | Name one of the 10 largest islands in the world.             | Ranked by area, largest first. #10 scores 10.                            |
| sci-largest-moons-by-diameter           | science   | hard       | 2024      | Name one of the 10 largest moons in the solar system.        | Ranked by diameter, largest first. #10 scores 10.                        |

Chronology `rankHint` direction is draft. Check it against each question's rank order in the data.

Chosen for stable rankings. Six are chronological or numerical orderings that never change. Four are measurements that move slowly.

## TODO for the user

1. **Seed file not written.** My edit hook rejected `src/data/questions.seed.json` as out of scope, and a draft copy elsewhere was rejected too. The 10 questions are listed above. Ask a builder to author the JSON in the ADR-0001 shape.
2. **`unverified` is not in ADR-0001.** The schema allows `draft | verified | needs-review | retired`. The seed uses `draft`. Decide whether to add `unverified` by ADR.
3. **`lastVerifiedOn` is `null`.** I wrote every question from memory and have not checked it against a source. A date would claim a check that didn't happen. Each source has `accessedOn: 2026-12-07` as a placeholder for the same reason.
4. **Category ids are invented.** `geography`, `science`, `history`, `film`, `sport` need to match `src/data/categories.ts`.
5. **Check every source URL.** All are Wikipedia, NASA or IUPAC pages I believe exist. I haven't opened them.
6. **Higher-risk questions:**
   - `geo-largest-islands-by-area`: approximate areas, Honshu and ranks 11 to 15 especially. The "four of the ten" fun fact needs a check.
   - `sci-largest-moons-by-diameter`: ranks 8 to 10 sit within 55 km of each other.
   - `geo-highest-mountains-by-elevation`: confirm 2020 elevations for ranks 6 to 10.
   - `hist-first-ten-us-presidents`: confirm the 31-day Harrison fact.
   - `sport-summer-olympic-hosts-1988-2024`: only 2 extra answers (ADR recommends 5). Check the Paris "third Games" fun fact.
   - `film-best-picture-winners-2010-2019`: confirm the 2024 extra (Anora).
7. **Chronological questions** use "position in time" as rank. Confirm this fits the product, since ADR-0001 describes a ranked metric.
8. **Share link:** add the production URL to the share text.
9. **Expired-while-typing rule:** decide whether the unsent input is scored. ADR-0005 wasn't read for this draft, so check the feedback chip copy against it.
10. **Streak and daily reset time:** the copy says midnight. Confirm midnight local time against ADR-0003.

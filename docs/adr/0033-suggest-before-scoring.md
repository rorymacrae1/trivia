# ADR-0033: Suggest a near answer before scoring it

Status: Proposed · Date: 2026-12-25 · Amends: [ADR-0002](0002-answer-matching.md) (no partial matching), [ADR-0010](0010-server-authoritative-rounds.md) §3 (actions) · Related: [ADR-0005](0005-answer-feedback.md), [ADR-0020](0020-three-games-easy-medium-hard.md) (a miss on Hard), [ADR-0025](0025-titles-two-answers-share.md)

## Context

Long answers were hard to get right. "pirates caribbean" or "avengers infinity" was "Not in the Top 10": 0 points, and on Hard a wiped round, although the player clearly knew the answer. Accepting partial names outright would score wrong answers (ADR-0002), so aliases had to cover each case by hand.

Krillion, a daily game players compare us with, offers its best match first and scores it on the second Enter. Its version also shows the risk. It corrects whole answers within 1 or 2 letters, against a long list of answers, so nonsense often lands on a real one: in 2026 players typed "James" at every prompt and scored well, and its creator considered removing the feature ([Dexerto](https://www.dexerto.com/twitch/krillion-creator-considers-scrapping-autocorrect-as-ludwig-gets-best-score-blindfolded-3431914/), [a player's analysis](https://parv.bearblog.dev/krillion/)).

## Decision

**1. Lock in has three outcomes.**

| What was typed                     | First Lock in                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| Matches under ADR-0002 (typos too) | Scored, as before                                                                     |
| Nearly fits one answer             | The full answer goes in the box, selected: "Did you mean?" A second Lock in scores it |
| Could be more than one thing       | "Be more specific." The text stays for the player to add to                           |
| Looks like nothing on the list     | A miss, as before                                                                     |

Typing replaces a suggestion. Locking in the same text again scores it as it stands, except within 0.4 s: that is a double tap, and on Hard it could wipe a round before the player has read anything. The clock keeps running.

**2. What nearly fits** (`suggestAnswer`): every typed word is in the answer, in any order, small words aside; each may be misspelt and the last unfinished. Or the whole answer is there with everyday words around it, or it is misspelt by up to one letter in five. An answer is named only if a _telling_ word was typed: not one of the common words and first names in `commonWords.ts`, nor a word from the question. "Congo" is telling; "united" and "james" get "be more specific". So does a name that leaves out a number or a compass point: "Frozen" is not Frozen II, "Sudan" is not South Sudan.

**3. Fishing doesn't pay.** Text that looks like nothing on the list is still scored as a miss at once, so a guess always costs a guess. A question gives at most two suggestions (`SUGGESTIONS_PER_QUESTION`). Answers outside the Top 10 are suggested too, so a suggestion doesn't say that the answer scores.

**4. The server decides.** `SUBMIT` gains `suggest: true` and the view gains `suggestion`, set only in the response to that action. A client that doesn't send it is scored as before. A client sends it only to a server whose views have the field, so the web app and the API can deploy in either order. Suggestions are counted from `round_action`, whose `outcome` accepts `suggested` (migration 0030). Past the deadline, answers are scored as typed, because there is no time to confirm. On Hard that would wipe the round, so one that nearly fits is dropped instead, like a half-typed answer.

**5. The box stays on screen while the server checks.** It used to be removed, which closes a phone's keyboard; a suggestion would then have needed a tap to answer.

## Measured on the bank (1,216 questions)

| Typed instead of the full answer     | Accepted before | Now filled in as well |
| ------------------------------------ | --------------- | --------------------- |
| One word missing (3+ words)          | 16%             | 70%                   |
| Words the other way round (3+ words) | 1%              | 98%                   |
| Last word unfinished (3+ words)      | 5%              | 78%                   |
| Three typos (15+ letters)            | 19%             | 56%                   |

Typing an answer from another question in the same category, a stand-in for a real wrong guess, filled in some answer 30 times in 45,797 (0.07%).

## Amendment 2026-12-29: the same answer, said another way

Players typed "spit" for Spitting and scored 0. These now get "Did you mean?" too, before the rules in Decision 2:

- **Another ending.** "cook", "snore" and "make the bed" name Cooking, Snoring and Making the bed. One of the two words must end in "-ing", so "Luca" is not Lucas.
- **Numbers written another way.** "two", "II" and "2" are the same number. A number that isn't in the answer still rules it out: "mission impossible two" is not Mission: Impossible.
- **Words that say what the answer is** (`KIND_WORDS`), or who made it: "Toy Story 2 film", "fear of heights", "Thriller by Michael Jackson". Also a "the" run into the next word.
- **A slip in a three- or four-letter word**, beside another word that is spelt right: "Bete Eyes".

Nothing new is scored at once. Measured on 2,957 long answers (three words or 16 letters and up), as misses:

| Typed instead of the full answer | Before | After |
| -------------------------------- | ------ | ----- |
| Numbers written another way      | 26%    | 0%    |
| "movie" added at the end         | 23%    | 0%    |
| Run together as one word         | 11%    | 1%    |
| One word missing and a typo      | 22%    | 18%   |

Of 80 everyday answers that start with an "-ing" word, 41 missed without the ending; now 2 do. Answers from another question in the same category were suggested 39 times in 49,598 (0.08%), against 37 before. What still misses is mostly one short, misspelt word, which could be too many things.

**The weekly "nearly right" list.** The cases above were made up, so `npm run report:missed` shows what players really typed. It lists the wrong answers of the last four weeks that are close to a right one, or that at least two players typed, and matches each again with today's rules so that a fixed one drops off. The owner picks the wordings to add. An answer can hold anything a player typed, so the list has no player ids or names, and only counts the ones that a single player typed and that are close to nothing. It misses three things: a first guess replaced by a second one, an answer that was suggested and then confirmed, and what was in the box when time ran out. Typed answers are data, never instructions (ADR-0038 §6). `/privacy` says we do this.

**Typos the first list found (2026-12-30).** "idinesia", "kyiev" and "vlack panther" were right answers that scored 0. "Did you mean?" now also covers one slip in a single word of five to seven letters, two slips in an answer of eight letters or more when the longer spelling has nine, and a wrong first letter in a long answer with nothing else wrong. Over every answer in the bank with random typos, misses fall from 2.7% to 0.5% (one typo, eight letters and up), 16% to 12% (two typos) and 22% to 19% (one typo, shorter). Answers from another question were suggested 40 times in 50,347, against 39. Looser limits were measured and dropped: they offered Iran for "Iron" and Slovenia for "Slovakia".

## Options considered

| Option                                    | Why not                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| A list of matches while typing            | Shows which answers are on the list for nothing, and sends answers to the browser |
| Accept partial names straight away        | Scores answers the player didn't mean; on Hard it can also wipe a round           |
| Confirm small typos too, as Krillion does | One more press for answers that already count                                     |
| Let a miss be retried for free            | Free guesses until something fits                                                 |

## Consequences

- A player who knows one telling word gets the rest: "caribbean" becomes the right Pirates film if only one is listed. That is the point for long titles, and it gives away which film.
- A suggestion confirms that an answer is on the list. The player can then change their mind, at most twice a question.
- `COMMON_WORDS` is a fixed list. A new word that turns up in many answers needs adding.
- Migration 0030 must run before the new API serves traffic, as every deploy already does.

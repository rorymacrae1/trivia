# ADR-0001: Question data schema

Status: Accepted (prototype) · Date: 2026-12-07

## Context

Questions are the product. They must support scoring (rank → points), tolerant matching, editorial trust (sources, verification), daily scheduling, and a later move to Postgres without reshaping the data. Question IDs and rank data are **one-way doors**: stats, daily history and share links reference them.

## Decision

Content lives in `src/data/questions.seed.json` (one file for the whole bank) and is validated at load by a Zod schema in `src/domain/question.schema.ts`; types are in `src/domain/question.ts`. A unit test runs `content-lint` over the whole bank. Adding a category means an entry in `src/data/categories.ts` plus its questions appended to the seed file.

```ts
type Difficulty = 'easy' | 'medium' | 'hard'
type VerificationStatus = 'draft' | 'verified' | 'needs-review' | 'retired'

interface Question {
  schemaVersion: 1
  id: string // immutable kebab slug, e.g. "geo-largest-countries-by-area"; never reused
  prompt: string // includes the as-of qualifier, e.g. "...by area (2024)"
  rankHint: string // required, ≤ 90 chars, shown under the prompt (see addendum)
  categoryId: CategoryId // key into categories.ts registry
  difficulty: Difficulty
  ranking: {
    metric: string // ONE measurable quantity: "Total area", "Worldwide box office gross"
    unit?: string // "km²"
    order: 'desc' | 'asc'
    asOf: string // ISO date or year the ranking reflects
    methodology: string // names the metric and a data year; inclusions/exclusions, tie-break rule
  }
  answers: RankedAnswer[] // exactly 10, ranks 1..10 unique
  extraAnswers: ExtraAnswer[] // rank 11+ (required ≥ 3 by lint, aim for ≥ 5): valid but score 0, "just outside" feedback
  sources: { title: string; url: string; accessedOn: string }[] // ≥ 1 for 'verified'
  explanation?: string // shown on Round results
  verification: {
    status: VerificationStatus
    lastVerifiedOn: string | null
    verifiedBy?: string
    notes?: string
  }
  tags?: string[]
}

interface RankedAnswer {
  rank: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
  canonical: string // display form, "Democratic Republic of the Congo"
  aliases: string[] // "DRC", "DR Congo", "Congo-Kinshasa", "Zaire"
  value?: string // "2,344,858 km²" for the reveal
  fuzzy?: 'default' | 'off' // 'off' for numbers, codes, short or confusable answers
}
interface ExtraAnswer extends Omit<RankedAnswer, 'rank'> {
  rank: number
} // 11..n
```

**Content-lint rules** (fail the unit test suite):

- 10 answers with unique ranks 1–10. Extra ranks are > 10 and unique, with **at least 3 extras**.
- `ranking.methodology` names the metric (the text of `ranking.metric` before any parenthesis) and a four-digit data year.
- Chronology is rejected: `metric`, `methodology` and `rankHint` must not rank by date, year, order of events, release, accession or taking office, and prompts must not say "first N" or give a year range ("2010 to 2019").
- `rankHint` matches `Ranked by <metric>, <direction> first. #10 scores 10.` and is ≤ 90 chars.
- The seed bank has at least 6 questions per difficulty, so Unlimited and a Daily round (6 questions) can always be filled.
- After normalisation ([ADR-0002](0002-answer-matching.md)), no canonical name or alias collides across entries in the same question. Collisions are ambiguity and must be resolved by editing aliases.
- Pairs of entries whose normalised forms fall within the fuzzy distance of each other must set `fuzzy: 'off'` on at least one entry.
- `verified` requires ≥ 1 source and `lastVerifiedOn`. `lastVerifiedOn` older than 365 days produces a warning.
- Only `verified` questions are eligible for Daily. Unlimited may also use `needs-review` in dev builds.
- `id`s are unique across the bank. Retired questions are kept, never deleted, so history and stats can still resolve them.

Ties in source data: the methodology must state the tie-break (e.g. alphabetical, or a secondary metric). If no defensible tie-break exists, don't use the question. Points stay a strict 1–10 ladder.

## Addendum (2026-12-08): single-answer prompts and `rankHint`

The game takes one guess and rank N scores N points, so prompts must ask for a single answer ("Name one of the 10 highest-grossing films of all time worldwide.") and never imply an ordered list or reveal which answer is #10. A required `rankHint` (≤ 90 chars) states the metric and direction, with one wording pattern: "Ranked by <metric>, <direction> first. #10 scores 10." (for example "Ranked by worldwide box office, highest first. #10 scores 10.").

Content-lint rejects "in order" phrasing in prompts, and a missing, over-long or off-pattern `rankHint`.

## Addendum (2026-12-08): what counts as a Top 10 (product rule)

Every question is a genuine Top 10 of something: ONE measurable ranking metric (area, height, population, box office, medals, length, points), with the metric and data year stated, over a pool larger than ten so that #11 and below are real near-misses (at least 3 extras, aim for 5+).

Not allowed:

- Rankings by release date, year or any chronology ("first 10 presidents", "Pixar's first 10 films", "hosts 1988 to 2024").
- "Winners of X from year A to year B", complete sets and lists of exactly ten, or anything where rank is arbitrary (atomic number order, accession order).
- Rankings with no defensible tie-break.

Exception (2026-12-28): the owner asked for `film-first-ten-official-james-bond-films` and `hist-first-ten-presidents-of-the-usa`, which rank by date order. Exceptions are listed by id in `DATE_ORDER_ALLOWED` (`packages/content/src/lint.ts`), and only the owner adds one. On 2027-01-01 the owner added eight more, where the order is well known (months, Chinese zodiac, Disney and Pixar films, and similar). On 2027-01-02 the owner also allowed questions with exactly ten possible answers and so no near misses, and added Churchill's "we shall fight" speech to the order questions. Small pools are listed by id in `SMALL_POOLS`.

Ranking films by a measure such as worldwide box office is fine. The first seed bank broke this rule in six questions. They were replaced and their ids are retired (see `docs/data-notes.md`), never reused.

## Addendum (2026-12-08): editorial quality standard

Every question is scored out of 10. Automatic items are computed by `src/domain/quality.ts` and enforced or reported by `src/test/content-lint.test.ts`. Human items live in the required-by-default `checklist` field (all `false` and an empty `reviewerNote` until reviewed). `npm run report:questions` prints the score per question.

| # | Item | Checked by |
|---|---|---|
| 1 | Question is clear and unambiguous | Human: `checklist.clearAndUnambiguous` |
| 2 | Ranking has a defined methodology (names the metric, dated) | Lint |
| 3 | All ten answers independently verified | Human: `checklist.answersVerified` |
| 4 | Primary sources recorded (at least one, with `sourceRetrievedOn`) | Lint |
| 5 | Ranking date or effective period documented (`ranking.rankingEffectiveDate`) | Lint |
| 6 | Aliases and spelling variants covered | Warning report (multi-word, numbered or punctuated answers with no alias) |
| 7 | No unresolved ties (equal values across ranks 1 to 11) | Lint |
| 8 | Appropriate for its difficulty | Human: `checklist.difficultyAppropriate` |
| 9 | Fits gameplay time: prompt at most 110 chars, answerable in about 10 to 20 s (timers: Easy 120 s, Medium 90 s, Hard 60 s, six questions per round) | Lint |
| 10 | Interesting reveal or learning opportunity | Human: `checklist.interestingReveal` |

`status: "verified"` is only valid with `checklist.answersVerified` (item 3), at least one source (item 4) and `lastVerifiedOn`. `draft` is always allowed.

Required `contentType`:

| Value | Examples | Rule |
|---|---|---|
| `objective` | largest countries, longest rivers, highest mountains | Excellent. Preferred. |
| `data-dependent` | most spoken languages, best-selling films, career records | Good. Lint requires a dated `rankingEffectiveDate`, a dated methodology and a dated source. |
| subjective (not representable) | best footballers, greatest films, most influential people | Avoid initially. The schema rejects it. |

## Options considered

| Option                                          | Pros                                                                      | Cons                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| **Typed TS modules + Zod (chosen)**             | Type-safe authoring, tree-shakable, schema doubles as future API contract | Content edits need a rebuild                          |
| JSON files + JSON Schema                        | Editor-agnostic, easy CMS import later                                    | Weaker authoring ergonomics, a second schema language |
| Normalised relational shape now (answers table) | Mirrors Postgres                                                          | Over-engineered for bundled mocks                     |

## Consequences

- Maps cleanly to Postgres later: `questions` (jsonb `ranking`, `verification`), `answers(question_id, rank, canonical, aliases text[])`, `sources`.
- Answers ship in the client bundle, so they are visible in devtools. This is accepted for the prototype (see critique #12).
- `schemaVersion` allows content migrations without breaking stored history.

## Addendum (2026-12-08): schemaVersion 2, PRD §8.2 metadata (M4a)

One-way door. `schemaVersion` is now `2`, with these changes (the seed was rewritten in place; there is no runtime migration, because stored data references question ids only):

| Change | Detail |
|---|---|
| Added `contentVersion` | Integer ≥ 1, all questions start at 1. Bump on any change to answers, aliases, ranking or prompt. The Daily schedule pins `{ id, contentVersion }` (ADR-0003, ADR-0007). |
| `sources[].accessedOn` → `sourceRetrievedOn` | Same meaning. |
| `ranking.asOf` → `rankingEffectiveDate` | Same meaning. |
| `verification.status` → `verification.approvalStatus` | Same values: `draft`, `verified`, `needs-review`, `retired`. |

The field names in the interface above are the schemaVersion 1 names; read them through this table. Rules that mention `status`, `asOf` or `accessedOn` apply to the renamed fields.

## Addendum (2026-12-08): draft questions in the prototype Daily

The rule "only `verified` questions are eligible for Daily" is the production rule. Per [ADR-0007](0007-daily-reset-europe-london-and-any-order.md), the prototype Daily schedule may include `draft` questions (entries marked `prototype: true`, never imported to production) because no seed question has been human-verified yet. Production requires `approvalStatus: 'verified'`.

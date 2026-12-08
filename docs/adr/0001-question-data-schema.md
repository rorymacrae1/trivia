# ADR-0001: Question data schema

Status: Accepted (prototype) · Date: 2026-12-07

## Context

Questions are the product. They must support scoring (rank → points), tolerant matching, editorial trust (sources, verification), daily scheduling, and a later move to Postgres without reshaping the data. Question IDs and rank data are **one-way doors**: stats, daily history and share links reference them.

## Decision

Content lives in `src/data/questions/<categoryId>.ts` as typed objects. A Zod schema in `src/domain/question.ts` validates it, and a unit test runs `content-lint` over the whole bank.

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
    metric: string // "Total area"
    unit?: string // "km²"
    order: 'desc' | 'asc'
    asOf: string // ISO date or year the ranking reflects
    methodology: string // how the list was built, inclusions/exclusions, tie-break rule
  }
  answers: RankedAnswer[] // exactly 10, ranks 1..10 unique
  extraAnswers: ExtraAnswer[] // rank 11+ (optional, recommended ≥ 5): valid but score 0, "just outside" feedback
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

- 10 answers with unique ranks 1–10. Extra ranks are > 10 and unique.
- After normalisation ([ADR-0002](0002-answer-matching.md)), no canonical name or alias collides across entries in the same question. Collisions are ambiguity and must be resolved by editing aliases.
- Pairs of entries whose normalised forms fall within the fuzzy distance of each other must set `fuzzy: 'off'` on at least one entry.
- `verified` requires ≥ 1 source and `lastVerifiedOn`. `lastVerifiedOn` older than 365 days produces a warning.
- Only `verified` questions are eligible for Daily. Unlimited may also use `needs-review` in dev builds.
- `id`s are unique across the bank. Retired questions are kept, never deleted, so history and stats can still resolve them.

Ties in source data: the methodology must state the tie-break (e.g. alphabetical, or a secondary metric). If no defensible tie-break exists, don't use the question. Points stay a strict 1–10 ladder.

## Addendum (2026-12-08): single-answer prompts and `rankHint`

The game takes one guess and rank N scores N points, so prompts must ask for a single answer ("Name one of Pixar's first 10 feature films.") and never imply an ordered list or reveal which answer is #10. A required `rankHint` (≤ 90 chars) states how ranking maps to points, with one wording pattern:

- Chronology: "Ranked by release date. The later it came out, the more it scores."
- Measured ranking: "Ranked by <metric>, <direction>. #10 scores 10."

Content-lint rejects "in order" phrasing in prompts and a missing or over-long `rankHint`.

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

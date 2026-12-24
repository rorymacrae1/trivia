import { shuffled } from '../clock'
import type { Difficulty } from '../question'

export interface UnlimitedFilter {
  categories: readonly string[]
  difficulty: Difficulty | 'mixed'
}

export interface UnlimitedCandidate {
  id: string
  categoryId: string
  difficulty: Difficulty
}

/**
 * Candidates in the chosen categories. Easy takes only questions labelled easy; every other level takes any
 * question (ADR-0032). Eligibility by approval status is the caller's (it differs per data source).
 */
export function unlimitedPool<T extends UnlimitedCandidate>(
  candidates: readonly T[],
  filter: UnlimitedFilter,
): T[] {
  const categories = new Set(filter.categories)
  return candidates.filter(
    (q) =>
      categories.has(q.categoryId) && (filter.difficulty !== 'easy' || q.difficulty === 'easy'),
  )
}

/** A question the player missed may come back in Unlimited after this rest (ADR-0027). */
export const REVISIT_REST_MS = 3 * 86_400_000
/** At most this many of a round's questions are ones the player missed before; the rest are fresh. */
export const REVISIT_PER_ROUND = 1
/** Only the player's newest this-many answers are looked at, on the server and on the device alike. */
export const REVISIT_LOOKBACK_ANSWERS = 100

/** What `missedToRevisit` reads of a finished round. A `RoundResult` fits. */
export interface RevisitRound {
  finishedAt: number
  records: readonly { questionId: string; points: number; result: { kind: string } }[]
}

const MISSED = new Set(['none', 'extra', 'ambiguous', 'unanswered'])

/**
 * Questions the player got wrong, or ran out of time on, in a round that finished at least `REVISIT_REST_MS` ago,
 * newest miss first. A skip isn't a miss. A question they have since scored on is left out. Only the newest
 * `REVISIT_LOOKBACK_ANSWERS` answers count.
 */
export function missedToRevisit(rounds: readonly RevisitRound[], now: number): string[] {
  const sorted = [...rounds].sort((a, b) => b.finishedAt - a.finishedAt)
  const scored = new Set<string>()
  const missed: string[] = []
  let left = REVISIT_LOOKBACK_ANSWERS
  for (const r of sorted) {
    for (const rec of r.records) {
      if (left-- <= 0) return missed.filter((id) => !scored.has(id))
      if (rec.points > 0) scored.add(rec.questionId)
      else if (
        MISSED.has(rec.result.kind) &&
        r.finishedAt <= now - REVISIT_REST_MS &&
        !scored.has(rec.questionId) &&
        !missed.includes(rec.questionId)
      )
        missed.push(rec.questionId)
    }
  }
  return missed.filter((id) => !scored.has(id))
}

/**
 * Up to `count` random picks, preferring ids outside `exclude` and topping up from it when the pool is small. Up to
 * `REVISIT_PER_ROUND` of them come first from `revisit` (missed before, in that order), whether excluded or not.
 */
export function selectUnlimited<T extends UnlimitedCandidate>(
  candidates: readonly T[],
  filter: UnlimitedFilter,
  exclude: ReadonlySet<string>,
  count: number,
  rand: () => number,
  revisit: readonly string[] = [],
): T[] {
  const pool = shuffled(unlimitedPool(candidates, filter), rand)
  const byId = new Map(pool.map((q) => [q.id, q]))
  const again = revisit
    .map((id) => byId.get(id))
    .filter((q): q is T => q !== undefined)
    .slice(0, Math.min(REVISIT_PER_ROUND, count))
  const taken = new Set(again.map((q) => q.id))
  const fresh = pool.filter((q) => !exclude.has(q.id) && !taken.has(q.id))
  const used = pool.filter((q) => exclude.has(q.id) && !taken.has(q.id))
  // The revisit takes a random place in the round, so it isn't always question 1.
  const rest = [...fresh, ...used].slice(0, count - again.length)
  const at = again.length > 0 ? Math.floor(rand() * (rest.length + 1)) : 0
  return [...rest.slice(0, at), ...again, ...rest.slice(at)]
}

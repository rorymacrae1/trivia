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
 * Candidates in the chosen categories at the chosen difficulty; `mixed` takes every difficulty (ADR-0020).
 * Eligibility by approval status is the caller's (it differs per data source).
 */
export function unlimitedPool<T extends UnlimitedCandidate>(
  candidates: readonly T[],
  filter: UnlimitedFilter,
): T[] {
  const categories = new Set(filter.categories)
  return candidates.filter(
    (q) =>
      categories.has(q.categoryId) &&
      (filter.difficulty === 'mixed' || q.difficulty === filter.difficulty),
  )
}

/** Up to `count` random picks, preferring ids outside `exclude` and topping up from it when the pool is small. */
export function selectUnlimited<T extends UnlimitedCandidate>(
  candidates: readonly T[],
  filter: UnlimitedFilter,
  exclude: ReadonlySet<string>,
  count: number,
  rand: () => number,
): T[] {
  const pool = shuffled(unlimitedPool(candidates, filter), rand)
  const fresh = pool.filter((q) => !exclude.has(q.id))
  const used = pool.filter((q) => exclude.has(q.id))
  return [...fresh, ...used].slice(0, count)
}

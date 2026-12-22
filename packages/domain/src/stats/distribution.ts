/**
 * Anonymous Daily score distribution (ADR-0017). `buckets[s]` is the number of players in the cohort who scored
 * exactly `s`. Pure: the server reads the counts, the client draws them.
 */

/** Below this many finishers nothing is shown: a percentile over a handful of players is noise (ADR-0017 §4). */
export const MIN_COHORT = 50
/** From this many finishers the percentile is exact; below it, it is floored to a multiple of 5. */
export const EXACT_COHORT = 500

/** Maximum score per difficulty and for the combined Daily (ADR-0017 §1). */
export const DISTRIBUTION_MAX = { easy: 60, medium: 60, hard: 60, combined: 180 } as const
export type DistributionKey = keyof typeof DISTRIBUTION_MAX

export type PercentileDetail = 'none' | 'banded' | 'exact'

export interface ScorePlacement {
  /** Finishers including the viewer. */
  cohort: number
  detail: PercentileDetail
  /** "Better than N% of players". Floored, so it never overstates; null below the minimum cohort. */
  beatPercent: number | null
  /** "Top M%", always `100 − beatPercent` and at least 1; null below the minimum cohort. */
  topPercent: number | null
}

export function cohortSize(buckets: readonly number[]): number {
  return buckets.reduce((sum, n) => sum + n, 0)
}

/**
 * Mid-rank placement: players below plus half of those tied (the viewer included), over the cohort, so ties split
 * evenly and the top scorer is not "100%". If the viewer's own score is not in the counts yet (a read that raced
 * their finish) they are added, so a viewer is always part of their cohort.
 */
export function placeScore(
  buckets: readonly number[],
  score: number,
  minCohort: number = MIN_COHORT,
): ScorePlacement {
  const s = Math.max(0, Math.floor(score))
  let below = 0
  for (let i = 0; i < Math.min(s, buckets.length); i += 1) below += buckets[i] ?? 0
  let equal = buckets[s] ?? 0
  let total = cohortSize(buckets)
  if (equal === 0) {
    equal = 1
    total += 1
  }
  if (total < minCohort)
    return { cohort: total, detail: 'none', beatPercent: null, topPercent: null }

  const exact = total >= EXACT_COHORT
  const raw = Math.floor(((below + equal / 2) / total) * 100)
  const beatPercent = exact ? raw : Math.floor(raw / 5) * 5
  return {
    cohort: total,
    detail: exact ? 'exact' : 'banded',
    beatPercent,
    topPercent: Math.max(1, 100 - beatPercent),
  }
}

/**
 * Counts for the chart, or null while the cohort is below the minimum (the counts are not shown either).
 * `minCohort` is lowered only on staging (ADR-0017 §10); production always uses MIN_COHORT.
 */
export function visibleBuckets(
  buckets: readonly number[],
  minCohort: number = MIN_COHORT,
): number[] | null {
  return cohortSize(buckets) >= minCohort ? [...buckets] : null
}

/** Adds adjacent scores into at most `maxBars` bars for drawing; the sum is unchanged. */
export function binBuckets(buckets: readonly number[], maxBars: number): number[] {
  const width = Math.max(1, Math.ceil(buckets.length / Math.max(1, maxBars)))
  const bars: number[] = []
  for (let i = 0; i < buckets.length; i += width) {
    bars.push(buckets.slice(i, i + width).reduce((sum, n) => sum + n, 0))
  }
  return bars
}

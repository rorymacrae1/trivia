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

/**
 * A smooth estimate of the shape behind the bars: each bar's count spread over its neighbours with a Gaussian of
 * `bandwidth` bars. The total is kept (counts near the ends are not lost off the edge), so the curve and the bars
 * enclose the same number of players. Drawing only; no percentile is read from it.
 */
export function smoothBuckets(bars: readonly number[], bandwidth: number): number[] {
  const sigma = Math.max(0.01, bandwidth)
  const n = bars.length
  const out = Array.from({ length: n }, () => 0)
  for (let i = 0; i < n; i += 1) {
    const count = bars[i] ?? 0
    if (count === 0) continue
    // Weights over the bars this one reaches, renormalised so a bar near an edge keeps all its players.
    const reach = Math.ceil(sigma * 4)
    const lo = Math.max(0, i - reach)
    const hi = Math.min(n - 1, i + reach)
    let total = 0
    const weights: number[] = []
    for (let j = lo; j <= hi; j += 1) {
      const w = Math.exp(-((j - i) ** 2) / (2 * sigma ** 2))
      weights.push(w)
      total += w
    }
    for (let j = lo; j <= hi; j += 1)
      out[j] = (out[j] ?? 0) + (count * (weights[j - lo] ?? 0)) / total
  }
  return out
}

/** The curve ends on a multiple of this, and never before `MIN_END`. */
const END_STEP = 5
const MIN_END = 20

/**
 * The score the curve is drawn up to: a little above the best one that day, not the maximum. Almost nobody gets near
 * the maximum, so a curve drawn that far leaves a good score in its left half.
 */
export function curveEnd(buckets: readonly number[], yourScore: number): number {
  const best = Math.max(
    yourScore,
    buckets.findLastIndex((n) => n > 0),
  )
  const end = Math.ceil((best * 11) / (10 * END_STEP)) * END_STEP
  return Math.min(buckets.length - 1, Math.max(MIN_END, end))
}

/** The curve is never spread by less than this share of the score range, so tied scores make a hump, not a spike. */
const MIN_SPREAD = 0.09

/**
 * How widely to spread each score when drawing the curve, in points (Terrell's maximal smoothing rule). The fewer the
 * players, the wider the spread, so a handful of scores gives one broad hump rather than a bump for each player.
 */
export function curveSpread(buckets: readonly number[]): number {
  const floor = Math.max(0, buckets.length - 1) * MIN_SPREAD
  const n = cohortSize(buckets)
  if (n === 0) return floor
  const mean = buckets.reduce((sum, count, score) => sum + count * score, 0) / n
  const variance = buckets.reduce((sum, count, score) => sum + count * (score - mean) ** 2, 0) / n
  return Math.max(floor, 1.144 * Math.sqrt(variance) * n ** -0.2)
}

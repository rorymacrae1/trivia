import { describe, expect, it } from 'vitest'
import {
  curveEnd,
  curveSpread,
  smoothBuckets,
  EXACT_COHORT,
  MIN_COHORT,
  binBuckets,
  cohortSize,
  placeScore,
  visibleBuckets,
} from '@t10/domain'

/** `n` players at each of the given scores, in a 0..max array. */
const counts = (max: number, at: Record<number, number>) =>
  Array.from({ length: max + 1 }, (_, s) => at[s] ?? 0)

describe('placeScore (ADR-0017 §3–§4)', () => {
  it.each([
    // [name, buckets, score, cohort, detail, beat, top]
    ['no players: the viewer alone', counts(60, {}), 30, 1, 'none', null, null],
    ['one player below the minimum', counts(60, { 30: 1 }), 30, 1, 'none', null, null],
    [
      '49 players, viewer included: still hidden',
      counts(60, { 30: 49 }),
      30,
      49,
      'none',
      null,
      null,
    ],
    ['50 players all tied: banded, half beaten', counts(60, { 30: 50 }), 30, 50, 'banded', 50, 50],
    ['50 players, viewer is the best', counts(60, { 10: 49, 60: 1 }), 60, 50, 'banded', 95, 5],
    ['50 players, viewer is the worst', counts(60, { 10: 1, 60: 49 }), 10, 50, 'banded', 0, 100],
    ['all zeros', counts(60, { 0: 100 }), 0, 100, 'banded', 50, 50],
    [
      '500 players: exact, top scorer is not 100%',
      counts(60, { 1: 499, 60: 1 }),
      60,
      500,
      'exact',
      99,
      1,
    ],
    [
      '500 players: exact mid-rank',
      counts(60, { 20: 100, 30: 300, 40: 100 }),
      30,
      500,
      'exact',
      50,
      50,
    ],
    ['500 players: exact, lowest', counts(60, { 0: 100, 40: 400 }), 0, 500, 'exact', 10, 90],
    ['combined maximum', counts(180, { 100: 49, 180: 1 }), 180, 50, 'banded', 95, 5],
  ] as const)('%s', (_name, buckets, score, cohort, detail, beat, top) => {
    expect(placeScore(buckets, score)).toEqual({
      cohort,
      detail,
      beatPercent: beat,
      topPercent: top,
    })
  })

  it('adds the viewer when their score is not in the counts yet', () => {
    const p = placeScore(counts(60, { 10: 49 }), 30)
    expect(p.cohort).toBe(50)
    expect(p.beatPercent).toBe(95)
  })

  it('floors the banded percentile to a multiple of 5 and never reports 0% top', () => {
    for (let hi = 1; hi <= 60; hi += 1) {
      const p = placeScore(counts(60, { 0: 60, [hi]: 40 }), hi)
      if (p.beatPercent === null || p.topPercent === null) throw new Error('hidden')
      expect(p.topPercent).toBeGreaterThanOrEqual(1)
      expect(p.beatPercent + p.topPercent).toBe(100)
    }
    const banded = placeScore(counts(60, { 5: 80, 6: 20 }), 6)
    expect(banded.beatPercent === null ? 1 : banded.beatPercent % 5).toBe(0)
  })

  it('is exact at the threshold and banded one below it', () => {
    expect(placeScore(counts(60, { 30: EXACT_COHORT }), 30).detail).toBe('exact')
    expect(placeScore(counts(60, { 30: EXACT_COHORT - 1 }), 30).detail).toBe('banded')
    expect(placeScore(counts(60, { 30: MIN_COHORT }), 30).detail).toBe('banded')
    expect(placeScore(counts(60, { 30: MIN_COHORT - 1 }), 30).detail).toBe('none')
  })

  it('treats a score above the array as its own entry', () => {
    expect(placeScore(counts(60, { 10: 99 }), 90).beatPercent).toBe(95) // 100 players: banded
  })
})

describe('a lowered minimum cohort (staging only, ADR-0017 §10)', () => {
  const counts = (at: Record<number, number>) => Array.from({ length: 61 }, (_, s) => at[s] ?? 0)

  it('shows the placement and counts from the lowered minimum, and nothing below it', () => {
    const three = counts({ 10: 1, 20: 1, 30: 1 })
    expect(placeScore(three, 30).detail).toBe('none')
    expect(placeScore(three, 30, 3)).toMatchObject({ cohort: 3, detail: 'banded', beatPercent: 80 })
    expect(visibleBuckets(three)).toBeNull()
    expect(visibleBuckets(three, 3)).toEqual(three)
    expect(placeScore(counts({ 10: 1, 20: 1 }), 20, 3).detail).toBe('none')
    expect(visibleBuckets(counts({ 10: 1, 20: 1 }), 3)).toBeNull()
  })
})

describe('visibleBuckets and binBuckets', () => {
  it('hides the counts below the minimum cohort and shows a copy above it', () => {
    expect(visibleBuckets(counts(60, { 5: MIN_COHORT - 1 }))).toBeNull()
    const shown = visibleBuckets(counts(60, { 5: MIN_COHORT }))
    expect(shown?.[5]).toBe(MIN_COHORT)
    expect(shown).toHaveLength(61)
  })

  it('bins to at most the requested number of bars without changing the total', () => {
    const buckets = counts(180, { 0: 3, 1: 4, 90: 10, 179: 2, 180: 1 })
    for (const max of [1, 5, 30, 181, 500]) {
      const bars = binBuckets(buckets, max)
      expect(bars.length).toBeLessThanOrEqual(Math.max(1, Math.min(max, 181)))
      expect(cohortSize(bars)).toBe(cohortSize(buckets))
    }
    expect(binBuckets([], 30)).toEqual([])
  })
})

describe('smoothBuckets', () => {
  const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0)

  it('keeps the total, including players on the first and last bar', () => {
    for (const bars of [[0, 0, 10, 0, 0], [8, 0, 0, 0, 0, 0, 0, 4], [5], []]) {
      expect(sum(smoothBuckets(bars, 1.5))).toBeCloseTo(sum(bars), 9)
    }
  })

  it('turns a spike into a symmetric hump centred on it', () => {
    const out = smoothBuckets([0, 0, 0, 0, 12, 0, 0, 0, 0], 1.5)
    expect(out[4]).toBe(Math.max(...out))
    expect(out[3]).toBeCloseTo(out[5] ?? 0, 9)
    expect(out[2]).toBeCloseTo(out[6] ?? 0, 9)
    expect(out[4]).toBeLessThan(12)
    expect(out[3] ?? 0).toBeGreaterThan(out[2] ?? 0)
  })

  it('is flat for empty counts and for an even spread away from the edges', () => {
    expect(smoothBuckets([0, 0, 0], 2)).toEqual([0, 0, 0])
    // Far enough from both ends that no bar's reach was cut short by an edge.
    const flat = smoothBuckets(
      Array.from({ length: 41 }, () => 5),
      1.5,
    )
    for (const v of flat.slice(12, 29)) expect(v).toBeCloseTo(5, 6)
  })
})

describe('curveSpread', () => {
  const counts = (at: Record<number, number>) => Array.from({ length: 61 }, (_, s) => at[s] ?? 0)

  it('spreads the same shape less as more players finish', () => {
    const few = curveSpread(counts({ 10: 2, 30: 4, 50: 2 }))
    const many = curveSpread(counts({ 10: 200, 30: 400, 50: 200 }))
    expect(few).toBeGreaterThan(many)
  })

  it('never falls below 9% of the range, even when everyone ties or nobody has played', () => {
    expect(curveSpread(counts({ 30: 1000 }))).toBeCloseTo(5.4)
    expect(curveSpread(counts({}))).toBeCloseTo(5.4)
    expect(curveSpread([])).toBe(0)
  })
})

describe('curveEnd', () => {
  const upTo = (best: number, max = 60) => Array.from({ length: max + 1 }, (_, s) => +(s === best))
  it.each([
    [32, 60, 40],
    [40, 60, 45],
    [58, 60, 60],
    [61, 180, 70],
    [0, 60, 20],
  ])('best %i of %i: ends at %i', (best, max, end) => {
    expect(curveEnd(upTo(best, max), 0)).toBe(end)
  })

  it('always has room for the player, whose score may not be counted yet', () => {
    expect(curveEnd(upTo(10), 50)).toBe(55)
  })
})

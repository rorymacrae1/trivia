import { describe, expect, it } from 'vitest'
import { fastAnswers, reviewReasons, type ReviewAnswer, type ReviewWeek } from '@t10/domain'

/** Six right answers, `gap` ms apart. */
const round = (gap: number, over: Partial<ReviewAnswer> = {}): ReviewAnswer[] =>
  Array.from({ length: 6 }, (_, i) => ({
    atMs: (i + 1) * gap,
    input: 'Barcelona',
    points: 5,
    skips: 0,
    ...over,
  }))
const week = (over: Partial<ReviewWeek> = {}): ReviewWeek => ({
  rounds: [round(8_000)],
  dayTotals: [30],
  before: { rounds: 0, points: 0 },
  ...over,
})

describe('weeks to review (ADR-0024 §3)', () => {
  it('an ordinary week is left alone', () => {
    expect(reviewReasons(week())).toEqual([])
    expect(reviewReasons({ rounds: [], dayTotals: [], before: { rounds: 0, points: 0 } })).toEqual(
      [],
    )
  })

  it('counts scoring answers sent sooner than they could be read and typed', () => {
    // 1 second to read plus 40 ms for each of 9 letters.
    expect(fastAnswers(round(1_359))).toBe(6)
    expect(fastAnswers(round(1_360))).toBe(0)
    expect(fastAnswers(round(100, { points: 0 }))).toBe(0)
    // Put off first, so there was time to think that the clock doesn't show.
    expect(fastAnswers(round(100, { skips: 1 }))).toBe(0)
  })

  it('reads the answers in the order they were given, whatever order they come in', () => {
    expect(fastAnswers(round(8_000).reverse())).toBe(0)
  })

  it('holds four fast answers in one round, not three', () => {
    const withFast = (n: number) => {
      let at = 0
      return round(0).map((a, i) => ({ ...a, atMs: (at += i < n ? 500 : 8_000) }))
    }
    expect(reviewReasons(week({ rounds: [withFast(3)] }))).toEqual([])
    expect(reviewReasons(week({ rounds: [withFast(3), withFast(3)] }))).toEqual([])
    expect(reviewReasons(week({ rounds: [withFast(4)] }))).toEqual(['fast_answers'])
  })

  it('holds a near-perfect day', () => {
    expect(reviewReasons(week({ dayTotals: [90, 169] }))).toEqual([])
    expect(reviewReasons(week({ dayTotals: [90, 170] }))).toEqual(['near_perfect'])
  })

  it("holds a high week at twice the player's own average, once there is enough to compare", () => {
    const jump = (rounds: number, dayTotals: number[], before: ReviewWeek['before']) =>
      reviewReasons({
        rounds: Array.from({ length: rounds }, () => round(8_000)),
        dayTotals,
        before,
      })
    const before = { rounds: 15, points: 300 } // 20 a round
    expect(jump(9, [120, 120, 120], before)).toEqual(['sudden_jump'])
    expect(jump(9, [120, 120, 119], before)).toEqual([])
    expect(jump(9, [120, 120, 120], { rounds: 15, points: 301 })).toEqual([])
    expect(jump(8, [120, 120, 120], before)).toEqual([])
    expect(jump(9, [120, 120, 120], { rounds: 14, points: 14 })).toEqual([])
    // A new player getting better at low scores isn't a jump.
    expect(jump(9, [60, 60, 60], { rounds: 15, points: 75 })).toEqual([])
  })
})

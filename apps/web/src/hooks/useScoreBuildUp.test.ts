import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildUpFrames, useScoreBuildUp } from './useScoreBuildUp'

const POINTS = [7, 0, 10, 3, 0, 8]

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useScoreBuildUp', () => {
  it('stands at the end when it is not played', () => {
    const { result } = renderHook(() => useScoreBuildUp(POINTS, false))
    expect(result.current).toEqual({ done: true, total: 28, shown: POINTS })
  })

  it('starts empty, climbs one question at a time and ends on the full score', () => {
    const { result } = renderHook(() => useScoreBuildUp(POINTS, true))
    expect(result.current).toEqual({ done: false, total: 0, shown: Array(6).fill(null) })
    const totals = [0]
    while (!result.current.done) {
      act(() => vi.advanceTimersToNextTimer())
      totals.push(result.current.total)
      const waiting = result.current.shown.indexOf(null)
      if (waiting > 0)
        expect(result.current.shown.slice(waiting).every((p) => p === null)).toBe(true)
    }
    expect(totals).toEqual(totals.toSorted((a, b) => a - b))
    expect(result.current).toEqual({ done: true, total: 28, shown: POINTS })
  })

  const totals = (values: number[]) => buildUpFrames(values).map((f) => f.total)

  it('a miss on Hard drops the count to 0, and it climbs from there to the score', () => {
    // +1, a miss that took it, a miss with nothing to lose, +3, +4 and one left out: 7, never 8.
    expect(totals([1, -1, 0, 3, 4, 0])).toEqual([1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 7, 7])
    const { result } = renderHook(() => useScoreBuildUp([1, -1, 0, 3, 4, 0], false))
    expect(result.current).toEqual({ done: true, total: 7, shown: [1, 0, 0, 3, 4, 0] })
  })

  it.each([
    ['won after the miss', [4, 9, -9, 0, 0, 0], 4],
    ['lost before they show', [-5, 5, 2, 0, 0, 0], 2],
  ])('points %s, on a question come back to, still end on the score', (_name, values, score) => {
    expect(totals(values).at(-1)).toBe(score)
    expect(Math.min(...totals(values))).toBeGreaterThanOrEqual(0)
  })

  it.each([
    ['a perfect round', Array(6).fill(10)],
    ['an empty round', Array(6).fill(0)],
  ])('%s takes under 4 seconds', (_name, points: number[]) => {
    const ms = buildUpFrames(points).reduce((sum, f) => sum + f.delay, 0)
    expect(ms).toBeLessThan(4000)
  })
})

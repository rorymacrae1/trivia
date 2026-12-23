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

  it.each([
    ['a perfect round', Array(6).fill(10)],
    ['an empty round', Array(6).fill(0)],
  ])('%s takes under 4 seconds', (_name, points: number[]) => {
    const ms = buildUpFrames(points).reduce((sum, f) => sum + f.delay, 0)
    expect(ms).toBeLessThan(4000)
  })
})

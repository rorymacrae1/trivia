import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { playCue } from '../lib/cues'
import { useLastTicks } from './useLastTicks'

vi.mock('../lib/cues', () => ({ playCue: vi.fn() }))
afterEach(() => vi.mocked(playCue).mockClear())

describe('useLastTicks', () => {
  it('ticks once for each of the last ten seconds, and not at zero or without a clock', () => {
    const { rerender } = renderHook(({ ms }) => useLastTicks(ms), {
      initialProps: { ms: 11_000 as number | null },
    })
    expect(playCue).not.toHaveBeenCalled()
    rerender({ ms: 10_000 })
    rerender({ ms: 9_800 })
    rerender({ ms: 9_500 })
    expect(playCue).toHaveBeenCalledTimes(1)
    rerender({ ms: 9_000 })
    expect(playCue).toHaveBeenCalledTimes(2)
    rerender({ ms: null })
    rerender({ ms: 0 })
    expect(playCue).toHaveBeenCalledTimes(2)
  })
})

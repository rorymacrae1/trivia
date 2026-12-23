import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useHitBuzz } from './useHitBuzz'

describe('useHitBuzz', () => {
  const vibrate = vi.fn()
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
  afterEach(() => vibrate.mockClear())

  it('buzzes on a new hit only, not on the hits a reloaded round already had', () => {
    const { rerender } = renderHook(({ hits }) => useHitBuzz(hits), { initialProps: { hits: 2 } })
    expect(vibrate).not.toHaveBeenCalled()
    rerender({ hits: 2 })
    expect(vibrate).not.toHaveBeenCalled()
    rerender({ hits: 3 })
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('stays still under reduced motion', () => {
    // jsdom has no matchMedia: give it one that says "reduce".
    Object.defineProperty(window, 'matchMedia', {
      value: () => ({ matches: true }),
      configurable: true,
    })
    const { rerender } = renderHook(({ hits }) => useHitBuzz(hits), { initialProps: { hits: 0 } })
    rerender({ hits: 1 })
    expect(vibrate).not.toHaveBeenCalled()
    Reflect.deleteProperty(window, 'matchMedia')
  })
})

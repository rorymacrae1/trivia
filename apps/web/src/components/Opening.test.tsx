import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEAVE_MS, Opening, PLAY_MS } from './Opening'
import { slack } from './tangle'

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom has no canvas; the strands are checked in the browser (e2e/opening.spec.ts).
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Opening', () => {
  it('shows the name, is hidden from screen readers, and leaves by itself', () => {
    const onDone = vi.fn()
    const { container } = render(<Opening ready onDone={onDone} />)
    expect(container).toHaveTextContent('Tengle')
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
    pass(PLAY_MS)
    expect(onDone).not.toHaveBeenCalled()
    pass(LEAVE_MS)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('stays up while the first screen is loading, then leaves', () => {
    const onDone = vi.fn()
    const { rerender } = render(<Opening ready={false} onDone={onDone} />)
    pass(10_000)
    expect(onDone).not.toHaveBeenCalled()
    rerender(<Opening ready onDone={onDone} />)
    pass(LEAVE_MS)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a tap', () => fireEvent.pointerDown(document.body)],
    ['a key', () => fireEvent.keyDown(document.body, { key: 'Tab' })],
  ])('%s skips it, even while loading', (_, skip) => {
    const onDone = vi.fn()
    render(<Opening ready={false} onDone={onDone} />)
    skip()
    pass(LEAVE_MS)
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

it('every strand of the tangle is loose at the start and straight at the end', () => {
  for (let strand = 0; strand < 10; strand++) {
    expect(slack(0, strand)).toBe(1)
    expect(Math.abs(slack(PLAY_MS, strand))).toBeLessThan(0.001)
  }
})

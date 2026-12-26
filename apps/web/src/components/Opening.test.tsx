import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEAVE_MS, Opening, OPENINGS } from './Opening'
import { slack } from './tangle'

const LONGEST_MS = 2100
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
  it.each(OPENINGS)(
    '%s shows the name, is hidden from screen readers, and leaves by itself',
    (scene) => {
      const onDone = vi.fn()
      const { container } = render(<Opening scene={scene} ready onDone={onDone} />)
      expect(container.textContent).toContain('Tengle')
      expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
      pass(1000)
      expect(onDone).not.toHaveBeenCalled()
      pass(LONGEST_MS - 1000)
      pass(LEAVE_MS)
      expect(onDone).toHaveBeenCalledTimes(1)
    },
  )

  it('stays up while the first screen is loading, then leaves', () => {
    const onDone = vi.fn()
    const { rerender } = render(<Opening scene="climb" ready={false} onDone={onDone} />)
    pass(10_000)
    expect(onDone).not.toHaveBeenCalled()
    rerender(<Opening scene="climb" ready onDone={onDone} />)
    pass(LEAVE_MS)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a tap', () => fireEvent.pointerDown(document.body)],
    ['a key', () => fireEvent.keyDown(document.body, { key: 'Tab' })],
  ])('%s skips it, even while loading', (_, skip) => {
    const onDone = vi.fn()
    render(<Opening scene="cards" ready={false} onDone={onDone} />)
    skip()
    pass(LEAVE_MS)
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

it('every strand of the tangle is loose at the start and straight at the end', () => {
  for (let strand = 0; strand < 10; strand++) {
    expect(slack(0, strand)).toBe(1)
    expect(Math.abs(slack(1900, strand))).toBeLessThan(0.001)
  }
})

import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Loading, LOADING_AFTER_MS } from './Loading'

describe('Loading', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows nothing for a quick load', () => {
    const { unmount } = render(<Loading />)
    act(() => vi.advanceTimersByTime(LOADING_AFTER_MS - 1))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('shows the ten strands, and says so, once a load takes a moment', () => {
    render(<Loading />)
    act(() => vi.advanceTimersByTime(LOADING_AFTER_MS))
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
    expect(screen.getByRole('status').querySelectorAll('circle')).toHaveLength(10)
  })
})

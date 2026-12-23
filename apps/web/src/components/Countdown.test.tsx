import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COUNTDOWN_FROM, Countdown } from './Countdown'

describe('Countdown', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('counts down from 3 and finishes once, only at the end', () => {
    const onDone = vi.fn()
    render(<Countdown label="Daily · Hard" onDone={onDone} onCancel={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent(`First question in ${COUNTDOWN_FROM}`)
    act(() => void vi.advanceTimersByTime(1000))
    act(() => void vi.advanceTimersByTime(1000))
    expect(screen.getByRole('status')).toHaveTextContent('First question in 1')
    expect(onDone).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(1000))
    expect(onDone).toHaveBeenCalledTimes(1)
    act(() => void vi.advanceTimersByTime(5000))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('starts now on request', () => {
    const onDone = vi.fn()
    render(<Countdown label="Daily · Hard" onDone={onDone} onCancel={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start now' }))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('backs out with Not now, and never finishes', () => {
    const onDone = vi.fn()
    const onCancel = vi.fn()
    render(<Countdown label="Daily · Hard" onDone={onDone} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('hides Not now once the round is being started', () => {
    render(<Countdown label="Daily · Hard" onDone={() => {}} onCancel={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start now' }))
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull()
  })
})

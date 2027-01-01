import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { botBox } from '../lib/botBox'
import { COUNTDOWN_FROM, Countdown, RoundWait, SLOW_START_MS } from './Countdown'
import { LOADING_AFTER_MS } from './Loading'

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

  it('does not stay on 1 while the round is on its way (ADR-0053)', () => {
    render(<Countdown label="Daily · Hard" onDone={() => {}} onCancel={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start now' }))
    // A quick start goes straight to the first question, with no screen flashing by in between.
    act(() => void vi.advanceTimersByTime(LOADING_AFTER_MS - 1))
    expect(screen.queryByText('Getting your questions…')).toBeNull()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByText('Getting your questions…')).toBeInTheDocument()
    expect(screen.queryByText('3')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('RoundWait', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('says a slow start costs no game time', () => {
    render(<RoundWait label="Daily · Hard" />)
    act(() => void vi.advanceTimersByTime(SLOW_START_MS - 1))
    expect(screen.queryByText(/longer than usual/)).toBeNull()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByRole('status')).toHaveTextContent("you won't lose any game time")
  })

  it('asks for the tick when Cloudflare is waiting for one, not for patience', () => {
    render(<RoundWait label="Daily · Hard" />)
    act(() => void vi.advanceTimersByTime(SLOW_START_MS))
    act(() => botBox.show(true))
    expect(screen.getByRole('status')).toHaveTextContent('Tick the box below to start.')
    expect(screen.queryByText(/longer than usual/)).toBeNull()
    act(() => botBox.show(false))
    expect(screen.queryByText(/Tick the box/)).toBeNull()
  })

  it('makes no such promise for a round whose clock is already running', () => {
    render(<RoundWait label="Daily · Hard" running />)
    act(() => void vi.advanceTimersByTime(SLOW_START_MS))
    expect(screen.getByRole('status')).toHaveTextContent("We're still trying.")
    expect(screen.getByRole('status')).not.toHaveTextContent('game time')
  })
})

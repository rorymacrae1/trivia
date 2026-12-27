import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Button, LinkButton } from './Button'
import { looped, pulled } from './knot'
import { BACK_MS, LEAVE_MS, OfflinePanel } from './OfflinePanel'

let network = true
let reaches = true
const say = (type: 'online' | 'offline') =>
  act(async () => {
    network = reaches = type === 'online'
    window.dispatchEvent(new Event(type))
    await vi.advanceTimersByTimeAsync(0)
  })
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  network = reaches = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => network)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!reaches) throw new TypeError('Failed to fetch')
      return new Response(null)
    }),
  )
})
afterEach(async () => {
  await say('online')
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('OfflinePanel', () => {
  it('is not there with a connection; says when it goes and when it is back, then leaves', async () => {
    const { container } = render(<OfflinePanel />)
    expect(container).toBeEmptyDOMElement()
    await say('offline')
    expect(screen.getByRole('status')).toHaveTextContent("You're offline")
    await say('online')
    expect(screen.getByRole('status')).toHaveTextContent("You're back online")
    expect(screen.queryByRole('button')).toBeNull()
    await pass(BACK_MS)
    await pass(LEAVE_MS)
    expect(container).toBeEmptyDOMElement()
  })

  it('goes straight back to offline when the connection drops again', async () => {
    render(<OfflinePanel />)
    await say('offline')
    await say('online')
    await pass(BACK_MS)
    await say('offline')
    await pass(BACK_MS + LEAVE_MS)
    expect(screen.getByRole('status')).toHaveTextContent("You're offline")
  })

  it('checks when asked, and says so when there is still nothing', async () => {
    render(<OfflinePanel />)
    await say('offline')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await pass(0)
    expect(screen.getByRole('status')).toHaveTextContent('Still no connection')
    reaches = true
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await pass(0)
    expect(screen.getByRole('status')).toHaveTextContent("You're back online")
  })
})

describe('needsConnection', () => {
  it('switches a link and a button off while offline, and leaves others alone', async () => {
    const pressed = vi.fn()
    render(
      <MemoryRouter>
        <LinkButton to="/daily" needsConnection onClick={pressed}>
          Play
        </LinkButton>
        <LinkButton to="/stats">Stats</LinkButton>
        <Button needsConnection onClick={pressed}>
          Start
        </Button>
      </MemoryRouter>,
    )
    const play = screen.getByRole('link', { name: 'Play' })
    play.focus()
    await say('offline')
    expect(play).toHaveAttribute('aria-disabled', 'true')
    expect(play).toHaveFocus()
    // A cancelled click goes nowhere.
    expect(fireEvent.click(play)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(pressed).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Stats' })).not.toHaveAttribute('aria-disabled')
    await say('online')
    expect(play).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled()
  })
})

it('the loop tightens and eases back while offline, and pulls out once the connection returns', () => {
  expect(pulled(Infinity)).toBe(0)
  expect(pulled(800)).toBeGreaterThan(0.3)
  expect(Math.abs(pulled(3500))).toBeLessThan(0.01)
  expect(looped({ tug: Infinity, back: null })).toBe(1)
  expect(looped({ tug: Infinity, back: BACK_MS })).toBe(0)
})

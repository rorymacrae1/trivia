import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DailyLevels } from '../../data/views/types'
import { AppContext, type AppServices } from '../../hooks/useApp'
import { RoundIntro } from './RoundIntro'

const TODAY = '2026-12-20'

const day = (hard: 'played' | 'ready'): DailyLevels => ({
  dateKey: TODAY,
  levels: [
    { difficulty: 'easy', state: 'played', score: 21 },
    { difficulty: 'medium', state: 'played', score: 21 },
    { difficulty: 'hard', state: hard, score: hard === 'played' ? 21 : null },
  ],
})

/** Opens the Easy Daily, already played. */
function open(dailyLevels: () => Promise<DailyLevels>) {
  const services = {
    clock: { now: () => Date.UTC(2026, 11, 20, 12) },
    rounds: { inspect: async () => ({ kind: 'played', score: 21, dateKey: TODAY }) },
    views: { dailyLevels },
  } as unknown as AppServices
  render(
    <AppContext.Provider value={services}>
      <MemoryRouter initialEntries={['/play/daily-easy/intro']}>
        <Routes>
          <Route path="/play/:roundId/intro" element={<RoundIntro />} />
          <Route path={`/daily/${TODAY}/summary`} element={<p>The summary</p>} />
        </Routes>
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

describe('RoundIntro for a Daily level already played', () => {
  afterEach(cleanup)

  it('goes to the summary once all three levels are done', async () => {
    open(async () => day('played'))
    expect(await screen.findByText('The summary')).toBeInTheDocument()
  })

  it('leads back to the Daily while a level is left', async () => {
    open(async () => day('ready'))
    expect(await screen.findByRole('link', { name: 'Back to Daily' })).toBeInTheDocument()
  })

  it('still says the level is done when the day cannot be read', async () => {
    open(async () => Promise.reject(new Error('no answer')))
    expect(await screen.findByRole('heading', { name: 'Done for today' })).toBeInTheDocument()
  })
})

describe('RoundIntro: starting a round (ADR-0053)', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  function intro(
    routeId: string,
    {
      kind = 'none',
      inspect = async () => ({ kind: 'ready' }),
      categories = async () => [{ id: 'geo', label: 'Geography' }],
    }: {
      kind?: 'none' | 'guest'
      inspect?: () => Promise<unknown>
      categories?: () => Promise<{ id: string; label: string }[]>
    } = {},
  ) {
    const rounds = {
      inspect,
      prepare: vi.fn(),
      dropPrepared: vi.fn(),
      start: vi.fn(async (): Promise<object> => ({ kind: 'started', playPath: '/play/r1' })),
    }
    const views = {
      categories: vi.fn(categories),
      features: async () => ({ leagues: false, signIn: [], botCheckKey: 'site-key' }),
      account: vi.fn(async () => ({ kind, name: null, streak: 0, logins: [] })),
    }
    const services = {
      clock: { now: () => Date.UTC(2026, 11, 20, 12) },
      progress: { loadSettings: async () => ({ lastUnlimited: null }) },
      rounds,
      views,
    } as unknown as AppServices
    // No 3-2-1, so Start goes straight to the part under test.
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }))
    const { unmount } = render(
      <AppContext.Provider value={services}>
        <MemoryRouter initialEntries={[`/play/${routeId}/intro`]}>
          <Routes>
            <Route path="/play/:roundId/intro" element={<RoundIntro />} />
            <Route path="/play/r1" element={<p>The round</p>} />
          </Routes>
        </MemoryRouter>
      </AppContext.Provider>,
    )
    return { rounds, views, unmount }
  }
  const startButton = () => screen.findByRole('button', { name: 'Start round' })

  it('a Daily does not wait for the categories, which it has no use for', async () => {
    const { views } = intro('daily-easy', { categories: () => new Promise(() => {}) })
    fireEvent.click(await startButton())
    expect(await screen.findByText('The round')).toBeInTheDocument()
    expect(views.categories).not.toHaveBeenCalled()
  })

  it('Unlimited fetches them while the rules are read', async () => {
    const { rounds, views } = intro('unl-mixed')
    const button = await startButton()
    await waitFor(() => expect(views.categories).toHaveBeenCalled())
    fireEvent.click(button)
    expect(await screen.findByText('The round')).toBeInTheDocument()
    expect(rounds.start).toHaveBeenCalledWith('unl-mixed', { categories: ['geo'], relaxed: false })
  })

  it('comes back to Start with a message when something on the way fails', async () => {
    intro('unl-mixed', { categories: () => Promise.reject(new Error('no answer')) })
    fireEvent.click(await startButton())
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't start the round.")
    expect(await startButton()).toBeEnabled()
  })

  it("runs a new player's bot check while the rules are read, and drops it if they leave", async () => {
    const { rounds, unmount } = intro('daily-easy')
    await startButton()
    await waitFor(() => expect(rounds.prepare).toHaveBeenCalledWith('site-key'))
    expect(rounds.start).not.toHaveBeenCalled()
    unmount()
    expect(rounds.dropPrepared).toHaveBeenCalled()
  })

  it('runs none for a player who has one behind them', async () => {
    const { rounds, views } = intro('daily-easy', { kind: 'guest' })
    await waitFor(() => expect(views.account).toHaveBeenCalled())
    fireEvent.click(await startButton())
    expect(await screen.findByText('The round')).toBeInTheDocument()
    expect(rounds.prepare).not.toHaveBeenCalled()
  })

  it('runs no check for a round that is not out yet', async () => {
    const { rounds, views } = intro('daily-easy', {
      inspect: async () => ({ kind: 'unavailable' }),
    })
    expect(await screen.findByText('Not ready yet')).toBeInTheDocument()
    await waitFor(() => expect(views.account).toHaveBeenCalled())
    expect(rounds.prepare).not.toHaveBeenCalled()
  })

  it('offers to resume when the round was created but every answer got lost', async () => {
    const inspect = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'ready' })
      .mockResolvedValue({ kind: 'resume', remainingMs: 170_000 })
    const { rounds } = intro('daily-easy', { kind: 'guest', inspect })
    rounds.start.mockResolvedValue({ kind: 'failed', reason: 'error' })
    fireEvent.click(await startButton())
    expect(await screen.findByRole('button', { name: 'Resume round' })).toBeEnabled()
    expect(screen.getByText(/2:50 remain/)).toBeInTheDocument()
  })
})

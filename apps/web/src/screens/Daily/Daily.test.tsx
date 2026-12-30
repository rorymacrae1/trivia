import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import type { CatchUpLevel, DailyLevels } from '../../data/views/types'
import { AppContext, type AppServices } from '../../hooks/useApp'
import { Daily } from './Daily'

const day = (easy: CatchUpLevel['state'], score: number | null = null): DailyLevels => ({
  dateKey: '2026-12-20',
  levels: [
    { difficulty: 'easy', state: easy, score },
    { difficulty: 'medium', state: 'ready', score: null },
    { difficulty: 'hard', state: 'ready', score: null },
  ],
})

const finished: DailyLevels = {
  dateKey: '2026-12-20',
  levels: (['easy', 'medium', 'hard'] as const).map((difficulty) => ({
    difficulty,
    state: 'played',
    score: 21,
  })),
}

function Summary() {
  const { pathname, search } = useLocation()
  return <p>Summary at {pathname + search}</p>
}

function open(
  known: DailyLevels | null,
  load: () => Promise<DailyLevels>,
  active?: string,
  at = '/daily',
) {
  const services = {
    clock: { now: () => Date.UTC(2026, 11, 20, 12) },
    rounds: { settle: async () => active ?? null },
    progress: { loadSettings: async () => ({ hasSeenHowTo: true }) },
    views: { dailyLevels: load, knownDailyLevels: () => known },
  } as unknown as AppServices
  render(
    <AppContext.Provider value={services}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/daily" element={<Daily />} />
          <Route path="/daily/:date/summary" element={<Summary />} />
        </Routes>
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

describe('Daily', () => {
  afterEach(cleanup)

  it('shows what is already known at once, then the answer', async () => {
    let answer: (d: DailyLevels) => void = () => {}
    open(day('ready'), () => new Promise((resolve) => (answer = resolve)))
    expect(screen.getAllByText('Ready')).toHaveLength(3)
    // Lets the page ask.
    await act(async () => {})
    await act(async () => answer(day('played', 21)))
    expect(screen.getByText('21 points')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Easy/ })).toBeNull()
    expect(screen.getAllByText('Ready')).toHaveLength(2)
  })

  it('claims nothing about a level until it knows', async () => {
    open(null, () => new Promise(() => {}))
    await act(async () => {})
    expect(screen.queryByText('Ready')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Easy/ })).toBeNull()
  })

  it('marks the round this device has running', async () => {
    open(null, async () => day('ready'), 'daily-easy')
    expect(await screen.findByRole('link', { name: /^Easy, in progress/ })).toBeInTheDocument()
  })

  it('goes to the summary once all three levels are done', async () => {
    open(null, async () => finished)
    expect(await screen.findByText('Summary at /daily/2026-12-20/summary')).toBeInTheDocument()
  })

  it('goes there at once when the app already knows', async () => {
    open(finished, () => new Promise(() => {}))
    await act(async () => {})
    expect(screen.getByText('Summary at /daily/2026-12-20/summary')).toBeInTheDocument()
  })

  it('takes the sign-in result along, so its message still shows', async () => {
    open(null, async () => finished, undefined, '/daily?signin=linked')
    expect(
      await screen.findByText('Summary at /daily/2026-12-20/summary?signin=linked'),
    ).toBeInTheDocument()
  })
})

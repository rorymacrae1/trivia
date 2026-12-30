import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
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

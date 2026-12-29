import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import type { CatchUpDay } from '../../data/views/types'
import { AppContext, type AppServices } from '../../hooks/useApp'
import { PlayMore } from './PlayMore'

const NOW = Date.UTC(2026, 11, 20, 12)

function open(catchUp: () => Promise<CatchUpDay[]>) {
  const services = {
    clock: { now: () => NOW },
    rounds: { settle: async () => null },
    views: { catchUp },
  } as unknown as AppServices
  render(
    <AppContext.Provider value={services}>
      <MemoryRouter>
        <PlayMore />
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

describe('PlayMore (ADR-0029)', () => {
  afterEach(cleanup)

  it('offers each missed level, resumes a running one and shows the score of a played one', async () => {
    open(async () => [
      {
        dateKey: '2026-12-19',
        levels: [
          { difficulty: 'easy', state: 'played', score: 0 },
          { difficulty: 'medium', state: 'playing', score: null },
          { difficulty: 'hard', state: 'ready', score: null },
        ],
      },
    ])
    expect(await screen.findByText('0 points')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Easy/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Resume Medium, 19 Dec 2026' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Play Hard, 19 Dec 2026' })).toHaveAttribute(
      'href',
      '/play/catchup-2026-12-19-hard/intro',
    )
  })

  it('still offers Unlimited when past Dailies fail to load', async () => {
    open(() => Promise.reject(new Error('offline')))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load past Dailies")
    expect(screen.getByRole('link', { name: 'Play Unlimited' })).toHaveAttribute(
      'href',
      '/unlimited',
    )
  })
})

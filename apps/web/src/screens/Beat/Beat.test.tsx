import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { summarizeDaily, type Difficulty } from '@t10/domain'
import type { CatchUpLevel } from '../../data/views/types'
import { AppContext, type AppServices } from '../../hooks/useApp'
import { Beat } from './Beat'

const NOW = Date.UTC(2026, 11, 27, 12)
const scored = (score: number) => ({ score, maxScore: 60, records: [] })

function open(
  path: string,
  mine: {
    today?: Partial<Record<Difficulty, number>>
    playing?: Difficulty[]
    past?: CatchUpLevel[]
  } = {},
) {
  const saveChallenge = vi.fn(async () => {})
  const done = Object.fromEntries(
    Object.entries(mine.today ?? {}).map(([d, score]) => [d, scored(score)]),
  )
  const services = {
    clock: { now: () => NOW },
    rounds: { settle: async () => null },
    progress: { saveChallenge },
    views: {
      daily: async () => ({ summary: summarizeDaily(done), playing: mine.playing ?? [] }),
      catchUp: async () => [{ dateKey: '2026-12-26', levels: mine.past ?? [] }],
    },
  } as unknown as AppServices
  render(
    <AppContext.Provider value={services}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="beat/:date/:scores" element={<Beat />} />
        </Routes>
      </MemoryRouter>
    </AppContext.Provider>,
  )
  return saveChallenge
}

const title = (name: string) => screen.findByRole('heading', { level: 1, name })

describe('Beat (ADR-0036)', () => {
  afterEach(cleanup)

  it('shows the score to beat, starts the first level and remembers the challenge', async () => {
    const saved = open('/beat/2026-12-27/e34h10')
    expect(await title('Can you beat 44?')).toBeInTheDocument()
    expect(screen.getByText(/A friend scored 44 on Easy and Hard/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Play Easy' })).toHaveAttribute(
      'href',
      '/play/daily-easy/intro',
    )
    // Saved in an effect, which can run just after the title appears.
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith({ dateKey: '2026-12-27', scores: { easy: 34, hard: 10 } }),
    )
  })

  it('goes on to the next level the friend played', async () => {
    open('/beat/2026-12-27/e34h10', { today: { easy: 40 }, playing: ['hard'] })
    expect(await screen.findByRole('link', { name: 'Resume Hard' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: 'Easy 34 40' })).toBeInTheDocument()
  })

  it.each([
    [40, 'You beat your friend'],
    [21, 'Your friend wins this one'],
    [34, "It's a draw"],
  ])('with %i on the board says "%s", and offers a challenge back', async (easy, verdict) => {
    const saved = open('/beat/2026-12-27/e34', { today: { easy } })
    expect(await title(verdict)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Challenge a friend' })).toBeInTheDocument()
    expect(saved).not.toHaveBeenCalled()
  })

  it('plays a past Daily as catch-up, and passes over a level that is not available', async () => {
    open('/beat/2026-12-26/e34m21', {
      past: [
        { difficulty: 'easy', state: 'unavailable', score: null },
        { difficulty: 'medium', state: 'ready', score: null },
      ],
    })
    expect(await screen.findByRole('link', { name: 'Play Medium' })).toHaveAttribute(
      'href',
      '/play/catchup-2026-12-26-medium/intro',
    )
    expect(screen.getByText(/won't change your streak/)).toBeInTheDocument()
  })

  it.each([
    ['/beat/2026-12-20/e34', 'This challenge has closed'],
    ['/beat/2026-12-28/e34', "This link doesn't work"],
    ['/beat/2026-12-27/e99', "This link doesn't work"],
  ])('%s: %s, with today to play instead', async (path, heading) => {
    open(path)
    expect(await title(heading)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: "Play today's Daily" })).toBeInTheDocument()
  })
})

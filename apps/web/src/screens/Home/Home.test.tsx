import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalProgressRepository } from '../../data/repositories/local'
import { LocalQuestionRepository } from '../../data/repositories/localQuestions'
import { LocalViews } from '../../data/views/local'
import { LocalRounds } from '../../hooks/rounds/local'
import { noHistoryImport } from '../../hooks/historyImport'
import { dailyKeyFromInstant, type Difficulty, type RoundResult } from '@t10/domain'
import { AppContext, type AppServices } from '../../hooks/useApp'
import { makeResult } from '../../test/fixtures'
import { DailySummary } from '../DailySummary/DailySummary'
import { Home } from './Home'

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)
const TODAY = dailyKeyFromInstant(NOW)
const progress = new LocalProgressRepository()
const questions = new LocalQuestionRepository()
const services: AppServices = {
  progress,
  views: new LocalViews(questions, progress),
  rounds: new LocalRounds({ questions, progress, clock: { now: () => NOW } }),
  historyImport: noHistoryImport,
  clock: { now: () => NOW },
}

const played = (
  d: Difficulty,
  outcomes: Parameters<typeof makeResult>[0],
  i: number,
): RoundResult =>
  makeResult(outcomes, {
    roundId: `daily-${d}`,
    mode: 'daily',
    difficulty: d,
    dateKey: TODAY,
    startedAt: NOW + i * 1000,
    finishedAt: NOW + i * 1000 + 500,
  })

const ZERO = ['none', 'none', 'none', 'none', 'none', 'none'] as const
const HITS = ['hit', 'hit', 'hit', 'hit', 'hit', 'hit'] as const

async function play(results: RoundResult[]) {
  for (const r of results) await progress.recordResult(r)
}

const home = (source: 'local' | 'api' = 'local') =>
  render(
    <AppContext.Provider value={services}>
      <MemoryRouter>
        <Home source={source} />
      </MemoryRouter>
    </AppContext.Provider>,
  )

beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

describe('Home Daily card: Not played', () => {
  it('0 played: no per-round scores and no 0', async () => {
    home()
    await screen.findByText(/3 rounds: Easy, Medium, Hard/)
    expect(screen.queryByText('Not played')).toBeNull()
    expect(screen.queryByText(/\d+ points?/)).toBeNull()
  })

  it('1 played: unplayed rounds say Not played; total counts played rounds only', async () => {
    await play([played('easy', HITS, 0)])
    home()
    expect(await screen.findByText('30 points so far')).toBeInTheDocument()
    expect(screen.getAllByText('Not played')).toHaveLength(2)
    expect(screen.getByText('30 points')).toBeInTheDocument()
  })

  it('3 played: no Not played', async () => {
    await play([played('easy', HITS, 0), played('medium', HITS, 1), played('hard', HITS, 2)])
    home()
    expect(await screen.findByText("Today's Daily is done. 90 points.")).toBeInTheDocument()
    expect(screen.queryByText('Not played')).toBeNull()
  })

  it('a played round that scored 0 shows 0, not Not played', async () => {
    await play([played('easy', ZERO, 0)])
    home()
    expect(await screen.findByText('0 points')).toBeInTheDocument()
    expect(screen.getAllByText('Not played')).toHaveLength(2)
    expect(screen.getByText('0 points so far')).toBeInTheDocument()
  })
})

describe('Daily summary: Not played', () => {
  const summary = () =>
    render(
      <AppContext.Provider value={services}>
        <MemoryRouter initialEntries={[`/daily/${TODAY}/summary`]}>
          <Routes>
            <Route path="/daily/:date/summary" element={<DailySummary />} />
          </Routes>
        </MemoryRouter>
      </AppContext.Provider>,
    )

  it('0 played: empty state', async () => {
    summary()
    expect(await screen.findByRole('heading', { name: 'No summary yet' })).toBeInTheDocument()
  })

  it('1 played: Not played for the others, the total so far', async () => {
    await play([played('medium', HITS, 0)])
    summary()
    expect(await screen.findByText(/1 of 3 played/, { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByText('30', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getAllByText('Not played')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument()
  })

  it('3 played: no Not played, with a played 0 shown as 0', async () => {
    await play([played('easy', HITS, 0), played('medium', ZERO, 1), played('hard', HITS, 2)])
    summary()
    expect(await screen.findByText(/3 of 3 played/, { selector: 'span' })).toBeInTheDocument()
    expect(screen.queryByText('Not played')).toBeNull()
    expect(screen.getByText('0 points')).toBeInTheDocument()
    expect(screen.getByText('60', { selector: 'span' })).toBeInTheDocument()
  })
})

describe('Home: the next step follows the day', () => {
  it("before any round: Play today's Daily, to the Daily page", async () => {
    home()
    const link = await screen.findByRole('link', { name: "Play today's Daily" })
    expect(link).toHaveAttribute('href', '/daily')
  })

  it('part way: goes straight to the next level', async () => {
    await play([played('easy', HITS, 0)])
    home()
    const link = await screen.findByRole('link', { name: 'Play Medium' })
    expect(link).toHaveAttribute('href', '/play/daily-medium/intro')
  })

  it('done: the summary and the time to the next Daily', async () => {
    await play([played('easy', HITS, 0), played('medium', ZERO, 1), played('hard', HITS, 2)])
    home()
    const link = await screen.findByRole('link', { name: "See today's summary" })
    expect(link).toHaveAttribute('href', `/daily/${TODAY}/summary`)
    expect(screen.getByText(/Next Daily in/)).toBeInTheDocument()
  })

  it('shows no league card when leagues are off (local mode)', async () => {
    home()
    await screen.findByRole('link', { name: "Play today's Daily" })
    expect(screen.queryByRole('link', { name: /League/ })).toBeNull()
  })
})

describe('Home: the last Daily (ADR-0026)', () => {
  const yesterday = (d: Difficulty) =>
    makeResult(HITS, {
      roundId: `daily-${d}`,
      mode: 'daily',
      difficulty: d,
      dateKey: dailyKeyFromInstant(NOW - 86_400_000),
      startedAt: NOW - 86_400_000,
      finishedAt: NOW - 86_400_000 + 500,
    })

  it('on the server, links to how everyone did once yesterday was played', async () => {
    await play([yesterday('easy')])
    home('api')
    const link = await screen.findByRole('link', { name: 'How everyone did in the last Daily' })
    expect(link).toHaveAttribute('href', `/daily/${dailyKeyFromInstant(NOW - 86_400_000)}/summary`)
  })

  it('on this device only, where there is nothing to reveal, has no such link', async () => {
    await play([yesterday('easy')])
    home('local')
    await screen.findByText(/3 rounds: Easy, Medium, Hard/)
    expect(screen.queryByRole('link', { name: /How everyone did/ })).toBeNull()
  })

  it('on the server, has no link when yesterday was not played', async () => {
    home('api')
    await screen.findByText(/3 rounds: Easy, Medium, Hard/)
    expect(screen.queryByRole('link', { name: /How everyone did/ })).toBeNull()
  })
})

describe('Home: latest achievements (ADR-0045)', () => {
  it('shows them without marking them as seen, so the results still announce them', async () => {
    const achievementsSeen = vi.fn(async () => {})
    const views = Object.assign(Object.create(services.views) as typeof services.views, {
      achievements: async () => ({
        earned: [{ id: 'high-five', earnedAt: 1, seen: false }],
        progress: {},
        medals: [],
      }),
      achievementsSeen,
    })
    render(
      <AppContext.Provider value={{ ...services, views }}>
        <MemoryRouter>
          <Home source="local" />
        </MemoryRouter>
      </AppContext.Provider>,
    )
    expect(await screen.findByRole('link', { name: /High five/ })).toBeInTheDocument()
    expect(achievementsSeen).not.toHaveBeenCalled()
  })
})

describe('Home streak: one missed day is covered (ADR-0044)', () => {
  const NOTE = 'You missed yesterday, and your streak is safe.'
  const onDay = (dateKey: string): RoundResult => ({
    ...played('easy', HITS, 0),
    roundId: `daily-${dateKey}`,
    dateKey,
  })

  it('says so the day after a missed day, before and after playing', async () => {
    await play([onDay('2026-12-05'), onDay('2026-12-06')])
    const { unmount } = home()
    expect(await screen.findByText('2-day streak')).toBeInTheDocument()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    unmount()

    await play([played('easy', HITS, 0)])
    home()
    expect(await screen.findByText('3-day streak')).toBeInTheDocument()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
  })

  it('says nothing when no day was missed, or when two were', async () => {
    await play([onDay('2026-12-07')])
    const { unmount } = home()
    expect(await screen.findByText('1-day streak')).toBeInTheDocument()
    expect(screen.queryByText(NOTE)).toBeNull()
    unmount()

    window.localStorage.clear()
    await play([onDay('2026-12-05')])
    home()
    expect(await screen.findByText('Finish a Daily to start a streak.')).toBeInTheDocument()
    expect(screen.queryByText(NOTE)).toBeNull()
  })

  it("the Daily summary says so too, but not on another day's", async () => {
    await play([onDay('2026-12-06'), played('easy', HITS, 0)])
    summary(TODAY)
    expect(await screen.findByText(NOTE)).toBeInTheDocument()
    cleanup()
    // The server gives today's streak with any day's summary.
    const { streak } = await services.views.daily(TODAY)
    const views = Object.assign(Object.create(services.views) as typeof services.views, {
      daily: async (d: string) => ({ ...(await services.views.daily(d)), streak }),
    })
    summary('2026-12-06', views)
    expect(await screen.findByText('2-day streak')).toBeInTheDocument()
    expect(screen.queryByText(NOTE)).toBeNull()
  })

  const summary = (date: string, views = services.views) =>
    render(
      <AppContext.Provider value={{ ...services, views }}>
        <MemoryRouter initialEntries={[`/daily/${date}/summary`]}>
          <Routes>
            <Route path="/daily/:date/summary" element={<DailySummary />} />
          </Routes>
        </MemoryRouter>
      </AppContext.Provider>,
    )
})

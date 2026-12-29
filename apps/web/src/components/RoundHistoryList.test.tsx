import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { buildRoundHistory } from '@t10/domain'
import { makeResult, T0 } from '../test/fixtures'
import { historyRowOf } from '../data/views/local'
import { RoundHistoryList } from './RoundHistoryList'

afterEach(cleanup)

describe('RoundHistoryList', () => {
  const older = makeResult(undefined, {
    roundId: 'daily-easy',
    mode: 'daily',
    difficulty: 'easy',
    dateKey: '2026-12-07',
    finishedAt: T0,
  })
  const newer = makeResult(['hit', 'none'], {
    roundId: 'unl-mixed',
    difficulty: 'mixed',
    timing: 'relaxed',
    durationMs: null,
    startedAt: T0 + 1000,
    finishedAt: T0 + 61_000,
  })
  const stale = makeResult(undefined, {
    roundId: 'unl-mixed',
    startedAt: T0 - 5000,
    finishedAt: T0 - 1000,
  })

  it('lists rounds newest first with date, mode, difficulty, score and time', () => {
    render(
      <MemoryRouter>
        <RoundHistoryList entries={buildRoundHistory([older, newer], {}).map(historyRowOf)} />
      </MemoryRouter>,
    )
    const items = within(screen.getByRole('list', { name: 'Round history' })).getAllByRole(
      'listitem',
    )
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Unlimited · Mixed')
    expect(items[0]).toHaveTextContent('5 points')
    expect(items[0]).toHaveTextContent('1:00')
    expect(items[0]).toHaveTextContent('Relaxed, untimed')
    expect(items[1]).toHaveTextContent('Daily · Easy')
    expect(items[1]).toHaveTextContent('7 Dec 2026')
  })

  it('links every stored round by round id and start time', () => {
    render(
      <MemoryRouter>
        <RoundHistoryList
          entries={buildRoundHistory([stale, older, newer], {}).map(historyRowOf)}
        />
      </MemoryRouter>,
    )
    const links = screen.getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      `/play/unl-mixed/results/${newer.startedAt}`,
      `/play/daily-easy/results/${older.startedAt}`,
      `/play/unl-mixed/results/${stale.startedAt}`,
    ])
    expect(new Set(links.map((l) => l.getAttribute('href'))).size).toBe(3)
  })

  it('leaves Daily rounds that are not in history as plain rows', () => {
    render(
      <MemoryRouter>
        <RoundHistoryList
          entries={buildRoundHistory([], { '2026-12-07': { easy: older } }).map(historyRowOf)}
        />
      </MemoryRouter>,
    )
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })
})

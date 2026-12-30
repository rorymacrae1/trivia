import { describe, expect, it } from 'vitest'
import {
  buildRoundHistory,
  buildShareText,
  roundBreakdown,
  summarizeDaily,
  type RoundResult,
} from '@t10/domain'
import { makeResult, T0 } from './fixtures'

describe('roundBreakdown', () => {
  it.each([
    ['hit', { correct: 1, incorrect: 0, skipped: 0 }],
    ['none', { correct: 0, incorrect: 1, skipped: 0 }],
    ['extra', { correct: 0, incorrect: 1, skipped: 0 }],
    ['ambiguous', { correct: 0, incorrect: 1, skipped: 0 }],
    ['skipped', { correct: 0, incorrect: 0, skipped: 1 }],
    ['unanswered', { correct: 0, incorrect: 0, skipped: 1 }],
  ] as const)('classifies %s', (outcome, expected) => {
    const { correct, incorrect, skipped } = roundBreakdown(makeResult([outcome]))
    expect({ correct, incorrect, skipped }).toEqual(expected)
  })

  it('counts a mixed round', () => {
    const b = roundBreakdown(makeResult(['hit', 'hit', 'none', 'extra', 'skipped', 'unanswered']))
    expect([b.correct, b.incorrect, b.skipped]).toEqual([2, 2, 2])
  })

  it('timed: time used is capped at the deadline', () => {
    const b = roundBreakdown(makeResult(undefined, { finishedAt: T0 + 200_000 }))
    expect(b).toMatchObject({ elapsedMs: 90_000, untimed: false })
  })

  it('relaxed: wall-clock elapsed, untimed', () => {
    const b = roundBreakdown(
      makeResult(undefined, { timing: 'relaxed', durationMs: null, finishedAt: T0 + 300_000 }),
    )
    expect(b).toMatchObject({ elapsedMs: 300_000, untimed: true })
  })
})

describe('buildRoundHistory', () => {
  const a = makeResult(undefined, {
    roundId: 'daily-easy',
    mode: 'daily',
    difficulty: 'easy',
    dateKey: '2026-12-07',
    startedAt: T0,
    finishedAt: T0 + 1000,
  })
  const b = makeResult(undefined, { startedAt: T0 + 5000, finishedAt: T0 + 9000 })
  const c = makeResult(undefined, { startedAt: T0 + 20_000, finishedAt: T0 + 30_000 })

  it('is newest first and flags every stored round as addressable', () => {
    const entries = buildRoundHistory([a, b, c], {})
    expect(entries.map((e) => e.result)).toEqual([c, b, a])
    expect(entries.map((e) => e.hasResultsPage)).toEqual([true, true, true])
  })

  it('adds Daily rounds missing from history without a results link', () => {
    const old: RoundResult = {
      ...a,
      roundId: 'daily-hard',
      difficulty: 'hard',
      startedAt: T0 - 9e6,
      finishedAt: T0 - 8e6,
    }
    const entries = buildRoundHistory([b], {
      '2026-12-01': { hard: old },
      '2026-12-07': { easy: a },
    })
    expect(entries.map((e) => e.result)).toEqual(
      [b, a, old].sort((x, y) => y.finishedAt - x.finishedAt),
    )
    expect(entries.find((e) => e.result === old)?.hasResultsPage).toBe(false)
  })

  it('does not duplicate a round present in both sources', () => {
    expect(buildRoundHistory([a], { '2026-12-07': { easy: a } })).toHaveLength(1)
  })

  it('uses the London date for Unlimited rounds', () => {
    const late = makeResult(undefined, { finishedAt: Date.UTC(2026, 5, 30, 23, 30) })
    expect(buildRoundHistory([late], {})[0]?.dateKey).toBe('2026-07-01')
  })
})

describe('buildShareText', () => {
  const url = 'https://top10.example'
  const daily = makeResult(['hit', 'none', 'skipped', 'hit', 'extra', 'hit'], {
    roundId: 'daily-medium',
    mode: 'daily',
    dateKey: '2026-12-08',
  })

  it('daily round', () => {
    expect(buildShareText({ kind: 'daily-round', result: daily, url })).toBe(
      ['Tengle Daily Medium, 8 Dec 2026: 15', '🟪⬛⬛🟪⬛🟪', '', url].join('\n'),
    )
  })

  it.each([
    [0, '⬛'],
    [1, '🟦'],
    [3, '🟦'],
    [4, '🟪'],
    [6, '🟪'],
    [7, '🟧'],
    [9, '🟧'],
    [10, '🟨'],
  ])('%i points is %s', (points, square) => {
    const r = makeResult(['hit'])
    r.records = r.records.map((rec) => ({ ...rec, points }))
    expect(buildShareText({ kind: 'daily-round', result: r, url }).split('\n')[1]).toBe(square)
  })

  it('shows a miss that cost points on Hard in red (ADR-0035)', () => {
    const r = makeResult(['hit', 'none', 'hit'], { difficulty: 'hard', mode: 'daily' })
    r.records = r.records.map((rec, i) => (i === 1 ? { ...rec, lost: 5 } : rec))
    expect(buildShareText({ kind: 'daily-round', result: r, url }).split('\n')[1]).toBe('🟪🟥🟪')
  })

  it('adds "Top N%" (ADR-0017) to a Daily round and a Daily summary, and nothing else about other players', () => {
    const round = { kind: 'daily-round', result: daily, url, topPercent: 12 } as const
    expect(buildShareText({ ...round, isToday: true }).split('\n')[1]).toBe('Top 12% today')
    expect(buildShareText(round).split('\n')[1]).toBe('Top 12%')
    const summary = buildShareText({
      kind: 'daily-summary',
      dateKey: '2026-12-08',
      daily: summarizeDaily({}),
      streak: 5,
      url,
      topPercent: 44,
      isToday: true,
    })
    expect(summary.split('\n')[1]).toBe('Top 44% today, 5-day streak')
  })

  it.each([null, undefined, 0, 101, 12.5, Number.NaN, -3])(
    'leaves the line out for %s (unknown or not a whole percentage)',
    (topPercent) => {
      const round = buildShareText({ kind: 'daily-round', result: daily, url, topPercent })
      expect(round).not.toMatch(/Top \d+%/)
      expect(round.split('\n')[1]).toBe('🟪⬛⬛🟪⬛🟪')
    },
  )

  it('an Unlimited round never carries a placement', () => {
    const r = makeResult(['hit'], { difficulty: 'mixed' })
    expect(
      buildShareText({ kind: 'unlimited-round', result: r, url, topPercent: 12 }),
    ).not.toContain('Top 12')
  })

  it('unlimited round: Mixed, London date of the finish', () => {
    const r = makeResult(['hit', 'unanswered'], {
      difficulty: 'mixed',
      endReason: 'expired',
      finishedAt: Date.UTC(2026, 5, 30, 23, 30),
    })
    expect(buildShareText({ kind: 'unlimited-round', result: r, url })).toBe(
      ['Tengle Unlimited Mixed, 1 Jul 2026: 5', '🟪⬛', '', url].join('\n'),
    )
  })

  it('labels Relaxed rounds', () => {
    const r = makeResult(undefined, { timing: 'relaxed', durationMs: null, endReason: 'ended' })
    expect(buildShareText({ kind: 'unlimited-round', result: r, url })).toContain(
      'Tengle Unlimited Medium (untimed), 8 Dec 2026',
    )
  })

  it('daily summary with an unplayed round and a played 0', () => {
    const zero = makeResult(['none', 'none', 'none', 'none', 'none', 'none'], {
      roundId: 'daily-hard',
      difficulty: 'hard',
      mode: 'daily',
    })
    const easy = { ...daily, roundId: 'daily-easy', difficulty: 'easy' as const }
    const text = buildShareText({
      kind: 'daily-summary',
      dateKey: '2026-12-08',
      daily: summarizeDaily({ easy, hard: zero }),
      streak: 0,
      url,
    })
    expect(text).toBe(
      [
        'Tengle, 8 Dec 2026: 15',
        '',
        '🟪⬛⬛🟪⬛🟪 Easy 15',
        'Medium not played',
        '⬛⬛⬛⬛⬛⬛ Hard 0',
        '',
        url,
      ].join('\n'),
    )
  })

  it('never contains prompts, answers or ranks', () => {
    const r = makeResult(['hit', 'extra'], { questionIds: ['secret-id', 'q1'] })
    r.records = r.records.map((rec) => ({ ...rec, input: 'Secret answer' }))
    const text = buildShareText({ kind: 'unlimited-round', result: r, url })
    expect(text).not.toMatch(/secret|#\d|rank/i)
  })
})

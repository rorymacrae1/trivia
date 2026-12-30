import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { drawScorecard, SCORECARD_COLOURS, summarizeDaily } from '@t10/domain'
import { makeResult } from '../test/fixtures'
import { dayScorecard, roundScorecard } from './shareCard'

const easy = makeResult(['hit', 'none', 'hit', 'none', 'none', 'hit'], {
  roundId: 'daily-easy',
  mode: 'daily',
  difficulty: 'easy',
  dateKey: '2026-12-08',
})
easy.records = easy.records.map((r) => ({ ...r, input: 'Secret answer' }))
const placing = { topPercent: 12, isToday: true }

describe('the Scorecard', () => {
  it('carries scores and points by question, never an answer', () => {
    const card = dayScorecard(summarizeDaily({ easy }), '2026-12-08', 4, placing)
    expect(card).toEqual({
      date: '8 Dec 2026',
      total: 15,
      notes: ['Top 12% today', '4-day streak'],
      levels: [
        { difficulty: 'easy', score: 15, points: [5, 0, 5, 0, 0, 5] },
        { difficulty: 'medium', score: null, points: [] },
        { difficulty: 'hard', score: null, points: [] },
      ],
    })
    const text = JSON.stringify(drawScorecard(card, 'tall'))
    expect(text).toContain('Not played')
    expect(text).not.toContain('Secret')
  })

  it('shows one round, and says when it was a catch-up or untimed', () => {
    const card = roundScorecard(
      { ...easy, mode: 'catchup', timing: 'relaxed' },
      { topPercent: null, isToday: false },
    )
    expect(card.notes).toEqual(['Catch-up', 'Untimed'])
    expect(card.levels).toHaveLength(1)
  })

  it('uses the colours of the app', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8')
    const token = (name: string): string => {
      const v = new RegExp(`${name}: ([^;]+);`).exec(css)?.[1] ?? ''
      return v.startsWith('var(') ? token(v.slice(4, -1)) : v
    }
    expect(SCORECARD_COLOURS.rungs).toEqual(
      Array.from({ length: 10 }, (_, i) => token(`--rung-${i + 1}`)),
    )
    expect(SCORECARD_COLOURS.ink).toBe(token('--navy-900'))
    expect(SCORECARD_COLOURS.bar).toBe(token('--ink-300'))
  })
})

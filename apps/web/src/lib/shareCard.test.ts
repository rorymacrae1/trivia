import { describe, expect, it } from 'vitest'
import { summarizeDaily } from '@t10/domain'
import { makeResult } from '../test/fixtures'
import { shareCardModel } from './shareCard'

describe('shareCardModel', () => {
  const easy = makeResult(['hit', 'none', 'hit', 'none', 'none', 'hit'], {
    roundId: 'daily-easy',
    mode: 'daily',
    difficulty: 'easy',
    dateKey: '2026-12-08',
  })
  const daily = summarizeDaily({ easy })

  it('carries scores and points by question, never an answer', () => {
    const m = shareCardModel(daily, '2026-12-08', 4, 12)
    expect(m.rows).toEqual([
      {
        level: 'Easy',
        score: `${easy.score} / 60`,
        questions: [
          { points: 5, label: '+5' },
          { points: 0, label: '0' },
          { points: 5, label: '+5' },
          { points: 0, label: '0' },
          { points: 0, label: '0' },
          { points: 5, label: '+5' },
        ],
      },
      { level: 'Medium', score: null, questions: [] },
      { level: 'Hard', score: null, questions: [] },
    ])
    expect(m.note).toBe('Top 12% · 4-day streak')
    const text = JSON.stringify(m)
    for (const rec of easy.records) if (rec.input) expect(text).not.toContain(rec.input)
  })

  it('leaves the note empty without a placing or a streak', () => {
    expect(shareCardModel(daily, '2026-12-08', 0, null).note).toBe('')
  })
})

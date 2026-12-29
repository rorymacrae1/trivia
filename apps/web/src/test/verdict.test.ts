import { describe, expect, it } from 'vitest'
import { isTopVerdict, roundVerdict } from '@t10/domain'

describe('roundVerdict', () => {
  it.each([
    ['easy', 0, 'A clean sheet. Next round is yours.'],
    ['easy', 9, 'On the board.'],
    ['easy', 10, 'Decent score.'],
    ['easy', 20, 'Good score.'],
    ['easy', 25, 'Great score.'],
    ['easy', 33, 'Brilliant score.'],
    ['medium', 3, 'On the board.'],
    ['medium', 10, 'Good score.'],
    ['medium', 17, 'Great score.'],
    ['medium', 25, 'Brilliant score.'],
    ['hard', 1, 'On the board.'],
    ['hard', 5, 'Good score.'],
    ['hard', 9, 'Great score.'],
    ['hard', 18, 'Brilliant score.'],
    ['mixed', 14, 'Good score.'],
    ['mixed', 60, 'Brilliant score.'],
  ] as const)('%s %i: %s', (difficulty, score, text) => {
    expect(roundVerdict({ difficulty, score })).toBe(text)
  })

  it('the same score is worth more on a harder level', () => {
    const at20 = (difficulty: 'easy' | 'medium' | 'hard') => roundVerdict({ difficulty, score: 20 })
    expect([at20('easy'), at20('medium'), at20('hard')]).toEqual([
      'Good score.',
      'Great score.',
      'Brilliant score.',
    ])
  })

  it('adds the share of players beaten, for that day', () => {
    const r = { difficulty: 'easy', score: 25, beatPercent: 70 } as const
    expect(roundVerdict({ ...r, isToday: true })).toBe(
      'Great score, better than 70% of players today.',
    )
    expect(roundVerdict({ ...r, isToday: false })).toBe(
      'Great score, better than 70% of players that day.',
    )
  })

  it('leaves the share out when unknown, below half, or for a score of 0', () => {
    const easy = { difficulty: 'easy', isToday: true } as const
    expect(roundVerdict({ ...easy, score: 25, beatPercent: null })).toBe('Great score.')
    expect(roundVerdict({ ...easy, score: 12, beatPercent: 45 })).toBe('Decent score.')
    expect(roundVerdict({ ...easy, score: 12, beatPercent: 50 })).toContain('better than 50%')
    expect(roundVerdict({ ...easy, score: 0, beatPercent: 50 })).not.toContain('better than')
  })

  it('only the top verdict is celebrated', () => {
    expect(isTopVerdict('hard', 18)).toBe(true)
    expect(isTopVerdict('easy', 32)).toBe(false)
  })
})

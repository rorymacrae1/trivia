import type { Question } from '@t10/domain'
import { describe, expect, it } from 'vitest'
import { loadCommittedContent } from '../scripts/loadContent'
import { formatMissedAnswers, missedAnswers } from '../scripts/missedAnswers'

const template = loadCommittedContent().questions[0] as Question
const films: Question = {
  ...template,
  id: 'films',
  prompt: 'Name one of the 10 biggest films.',
  answers: ['The Dark Knight', 'Frozen', 'Philippines'].map((canonical, i) => ({
    rank: i + 1,
    canonical,
    aliases: [],
    value: '1',
  })),
  extraAnswers: [],
}
const run = (typed: string, players = 1) =>
  missedAnswers([{ questionId: 'films', typed, players }], [films])

describe('missedAnswers', () => {
  it.each([
    ['the kight', 'The Dark Knight'],
    ['filipines', 'Philippines'],
  ])('shows one player’s answer when it is close to a right one: %s', (typed, closest) => {
    expect(run(typed).questions[0]?.misses).toEqual([{ typed, players: 1, closest }])
  })

  it.each([
    ['close to nothing', 'jane smith from leeds'],
    ['a message, not an answer', 'my name is jane and i really love the knight film'],
  ])('only counts what one player typed when it is %s', (_, typed) => {
    const result = run(typed)
    expect(result).toEqual({ questions: [], handled: 0, hidden: 1 })
    expect(formatMissedAnswers(result)).not.toContain('jane')
  })

  it('shows any wrong answer that two players typed', () => {
    expect(run('avatar', 2).questions[0]?.misses).toEqual([
      { typed: 'avatar', players: 2, closest: null },
    ])
  })

  it.each(['frozen', 'frozen film', 'dark knight'])('drops what is dealt with now: %s', (typed) => {
    expect(run(typed, 5)).toEqual({ questions: [], handled: 1, hidden: 0 })
  })

  it('puts the nearly right ones first and skips a question that is gone', () => {
    const result = missedAnswers(
      [
        { questionId: 'films', typed: 'avatar', players: 9 },
        { questionId: 'films', typed: 'the kight', players: 1 },
        { questionId: 'gone', typed: 'x', players: 3 },
      ],
      [films],
    )
    expect(result.questions[0]?.misses.map((m) => m.typed)).toEqual(['the kight', 'avatar'])
    expect(formatMissedAnswers(result)).toContain('the kight · 1 player · close to The Dark Knight')
  })
})

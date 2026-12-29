import { RoundResultQuestion } from '@t10/contracts'
import { describe, expect, it } from 'vitest'
import { loadCommittedContent } from '../scripts/loadContent'

/** A response the contract refuses is a 500, so one question outside it breaks the results of any round it is in. */
describe('the results reveal', () => {
  it('accepts the answers of every question in the bank', () => {
    const { answers, extraAnswers } = RoundResultQuestion.shape
    const refused = loadCommittedContent()
      .questions.filter(
        (q) =>
          !answers.safeParse(q.answers).success || !extraAnswers.safeParse(q.extraAnswers).success,
      )
      .map((q) => q.id)
    expect(refused).toEqual([])
  })
})

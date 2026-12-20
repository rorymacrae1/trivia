import { describe, expect, it } from 'vitest'
import { lintQuestion } from '../src/lint'
import { seedQuestions } from '../src/seedQuestions'

describe('lintQuestion: the committed bank', () => {
  // The same rules the pipeline applies to drafts, so a draft that passes is as good as a bank question.
  it.each(seedQuestions.map((q) => [q.id, q] as const))('%s has no findings', (_id, q) => {
    expect(lintQuestion(q)).toEqual([])
  })
})

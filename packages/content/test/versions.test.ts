import { describe, expect, it } from 'vitest'
import { versionProblems, type VersionedQuestion } from '../pipeline/versions'

const q: VersionedQuestion = {
  id: 'a',
  contentVersion: 2,
  contentType: 'data-dependent',
  prompt: 'Name one.',
  rankHint: 'Ranked by size.',
  ranking: { metric: 'Size', order: 'desc' },
  answers: [{ rank: 1, canonical: 'One', aliases: ['x', 'y'] }],
  extraAnswers: [],
}

describe('versionProblems', () => {
  it.each([
    ['an unchanged question', q, 0],
    ['a new prompt on the same version', { ...q, prompt: 'Name two.' }, 1],
    ['a new prompt on a new version', { ...q, prompt: 'Name two.', contentVersion: 3 }, 0],
    ['a new alias', { ...q, answers: [{ ...q.answers[0], aliases: ['z'] }] }, 1],
    [
      'aliases and keys in another order',
      {
        ...q,
        ranking: { order: 'desc', metric: 'Size' },
        answers: [{ rank: 1, canonical: 'One', aliases: ['y', 'x'] }],
      },
      0,
    ],
    ['an older version', { ...q, contentVersion: 1 }, 1],
    ['another content type', { ...q, contentType: 'evergreen', contentVersion: 3 }, 1],
  ])('%s', (_name, after, count) => {
    expect(versionProblems([q], [after as VersionedQuestion])).toHaveLength(count)
  })

  it('refuses a removed question and allows a new one', () => {
    expect(versionProblems([q], [])).toHaveLength(1)
    expect(versionProblems([], [q])).toEqual([])
  })
})

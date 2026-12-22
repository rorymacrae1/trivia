import { describe, expect, it } from 'vitest'
import type { Question } from '@t10/domain'
import { lintQuestion } from '../src/lint'
import { seedQuestions } from '../src/seedQuestions'

const states = seedQuestions.find((q) => q.id === 'geo-us-states-by-total-area') as Question

function renamed(names: Record<number, string | { canonical: string; aliases: string[] }>) {
  const rename = <T extends Question['answers'][number]>(a: T): T => {
    const to = names[a.rank]
    if (to === undefined) return a
    return { ...a, ...(typeof to === 'string' ? { canonical: to, aliases: [] } : to) }
  }
  return {
    ...states,
    answers: states.answers.map(rename),
    extraAnswers: states.extraAnswers.map(rename),
  }
}
const sharedFindings = (q: Question) => lintQuestion(q).filter((f) => f.rule === 'shared-title')

describe('content lint: shared titles (ADR-0025)', () => {
  it.each([
    ['trailing years', { 1: 'The Lion King 2019', 8: 'The Lion King 1994' }],
    ['a year after a comma', { 1: 'The Lion King, 2019', 8: 'The Lion King, 1994' }],
    ['leading years', { 1: '2019 The Lion King', 8: '1994 The Lion King' }],
    ['square brackets', { 1: 'The Lion King [2019]', 8: 'The Lion King [1994]' }],
    ['one name in brackets, one not', { 1: 'The Lion King (2019)', 8: 'The Lion King 1994' }],
    ['one in the Top 10, one outside', { 3: 'The Lion King 2019', 12: 'The Lion King 1994' }],
  ])('stops %s', (_name, names) => {
    expect(sharedFindings(renamed(names))).toMatchObject([
      { group: 'matching', message: expect.stringContaining('"lion king"') as string },
    ])
  })

  it('stops an alias that quietly gives the plain title to one version', () => {
    const q = renamed({
      1: 'The Lion King (2019)',
      8: { canonical: 'The Lion King (1994)', aliases: ['The Lion King'] },
    })
    expect(sharedFindings(q)).toHaveLength(1)
  })

  it.each([
    ['versions written "Title (year)"', { 1: 'The Lion King (2019)', 8: 'The Lion King (1994)' }],
    ['one answer that has the plain name', { 1: 'Colorado River', 8: 'Colorado River (Texas)' }],
    ['a sequel named after a year', { 1: 'Blade Runner', 8: 'Blade Runner 2049' }],
    ['different titles', { 1: 'Frozen (2013)', 8: 'Moana (2016)' }],
  ])('allows %s', (_name, names) => {
    expect(sharedFindings(renamed(names))).toEqual([])
  })
})

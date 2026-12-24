import { describe, expect, it } from 'vitest'
import {
  missedToRevisit,
  mulberry32,
  selectUnlimited,
  unlimitedPool,
  type UnlimitedCandidate,
} from '@t10/domain'

const c = (
  id: string,
  categoryId: string,
  difficulty: UnlimitedCandidate['difficulty'],
): UnlimitedCandidate => ({
  id,
  categoryId,
  difficulty,
})
const bank = [
  c('a1', 'geo', 'easy'),
  c('a2', 'geo', 'easy'),
  c('a3', 'geo', 'hard'),
  c('b1', 'film', 'easy'),
  c('b2', 'film', 'medium'),
  c('b3', 'sport', 'easy'),
]
const ids = (qs: readonly UnlimitedCandidate[]) => qs.map((q) => q.id).sort()

describe('unlimitedPool (ADR-0032: Easy takes easy questions only, the other levels take any)', () => {
  it.each([
    [['geo'], 'easy', ['a1', 'a2']],
    [['geo'], 'mixed', ['a1', 'a2', 'a3']],
    [['geo', 'film'], 'easy', ['a1', 'a2', 'b1']],
    [['geo', 'film'], 'medium', ['a1', 'a2', 'a3', 'b1', 'b2']],
    [['film'], 'hard', ['b1', 'b2']],
    [[], 'mixed', []],
  ] as const)('%j %s → %j', (categories, difficulty, expected) => {
    expect(ids(unlimitedPool(bank, { categories, difficulty }))).toEqual(expected)
  })
})

describe('selectUnlimited', () => {
  const filter = { categories: ['geo', 'film', 'sport'], difficulty: 'mixed' } as const

  it('is deterministic for a seeded rng and never repeats an id', () => {
    const a = selectUnlimited(bank, filter, new Set(), 6, mulberry32(7))
    const b = selectUnlimited(bank, filter, new Set(), 6, mulberry32(7))
    expect(a).toEqual(b)
    expect(new Set(a.map((q) => q.id)).size).toBe(6)
  })

  it('prefers questions outside exclude, then tops up from it', () => {
    const exclude = new Set(['a1', 'a2', 'a3', 'b1'])
    for (let seed = 0; seed < 50; seed++) {
      const picked = selectUnlimited(bank, filter, exclude, 4, mulberry32(seed)).map((q) => q.id)
      expect(picked.slice(0, 2).sort()).toEqual(['b2', 'b3'])
      expect(picked.slice(2).every((id) => exclude.has(id))).toBe(true)
    }
  })

  it('never gives Easy a harder question, even one missed before or when the pool is short', () => {
    const easy = { ...filter, difficulty: 'easy' } as const
    const picked = selectUnlimited(bank, easy, new Set(['a1']), 6, mulberry32(2), ['a3', 'b2'])
    expect(ids(picked)).toEqual(['a1', 'a2', 'b1', 'b3'])
  })

  it('returns fewer than count when the pool is small', () => {
    expect(
      selectUnlimited(
        bank,
        { categories: ['film'], difficulty: 'mixed' },
        new Set(),
        6,
        mulberry32(1),
      ),
    ).toHaveLength(2)
  })
})

describe('missed questions come back (ADR-0027)', () => {
  const filter = { categories: ['geo', 'film', 'sport'], difficulty: 'mixed' } as const
  const DAY = 86_400_000
  const NOW = 100 * DAY
  const rec = (questionId: string, kind: string, points = 0) => ({
    questionId,
    points,
    result: { kind },
  })

  it('takes one missed question, even one seen before, and fills the rest fresh', () => {
    const picked = selectUnlimited(bank, filter, new Set(['a1', 'b3']), 4, mulberry32(3), [
      'b3',
      'a1',
    ])
    expect(picked).toHaveLength(4)
    expect(picked.map((q) => q.id)).toContain('b3')
    expect(picked.map((q) => q.id)).not.toContain('a1')
    expect(new Set(picked.map((q) => q.id)).size).toBe(4)
  })

  it('ignores a missed question outside the chosen categories', () => {
    const picked = selectUnlimited(
      bank,
      { categories: ['geo'], difficulty: 'mixed' },
      new Set(),
      3,
      mulberry32(1),
      ['b1'],
    )
    expect(ids(picked)).toEqual(['a1', 'a2', 'a3'])
  })

  it.each([
    [
      'a wrong answer 3 days ago',
      [{ finishedAt: NOW - 3 * DAY, records: [rec('q', 'none')] }],
      ['q'],
    ],
    [
      'only 2 days ago: still resting',
      [{ finishedAt: NOW - 2 * DAY, records: [rec('q', 'none')] }],
      [],
    ],
    ['a skip is not a miss', [{ finishedAt: NOW - 5 * DAY, records: [rec('q', 'skipped')] }], []],
    [
      'out of time counts',
      [{ finishedAt: NOW - 5 * DAY, records: [rec('q', 'unanswered')] }],
      ['q'],
    ],
    [
      'scored since: left out',
      [
        { finishedAt: NOW - 5 * DAY, records: [rec('q', 'none')] },
        { finishedAt: NOW - 1 * DAY, records: [rec('q', 'ranked', 4)] },
      ],
      [],
    ],
    [
      'newest miss first, once each',
      [
        { finishedAt: NOW - 9 * DAY, records: [rec('old', 'none'), rec('q', 'extra')] },
        { finishedAt: NOW - 4 * DAY, records: [rec('q', 'ambiguous'), rec('new', 'none')] },
      ],
      ['q', 'new', 'old'],
    ],
    [
      'only the newest 100 answers count',
      [
        { finishedAt: NOW - 9 * DAY, records: [rec('too-old', 'none')] },
        {
          finishedAt: NOW - 4 * DAY,
          records: Array.from({ length: 100 }, (_, i) => rec(`hit${i}`, 'ranked', 1)),
        },
      ],
      [],
    ],
    [
      'the 100th answer still counts',
      [
        { finishedAt: NOW - 9 * DAY, records: [rec('last', 'none')] },
        {
          finishedAt: NOW - 4 * DAY,
          records: Array.from({ length: 99 }, (_, i) => rec(`hit${i}`, 'ranked', 1)),
        },
      ],
      ['last'],
    ],
  ])('%s', (_name, rounds, want) => {
    expect(missedToRevisit(rounds, NOW)).toEqual(want)
  })
})

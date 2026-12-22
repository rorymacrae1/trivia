import { describe, expect, it } from 'vitest'
import { mulberry32, selectUnlimited, unlimitedPool, type UnlimitedCandidate } from '@t10/domain'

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

describe('unlimitedPool (ADR-0018: the difficulty sets the clock, never the pool)', () => {
  it.each([
    [['geo'], 'easy', ['a1', 'a2', 'a3']],
    [['geo'], 'mixed', ['a1', 'a2', 'a3']],
    [['geo', 'film'], 'easy', ['a1', 'a2', 'a3', 'b1', 'b2']],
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

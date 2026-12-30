import { describe, expect, it } from 'vitest'
import { categories } from '@t10/content/categories'
import {
  ACHIEVEMENTS,
  addDays,
  MEDAL_REPEAT_MS,
  MEDAL_TIERS,
  medalAwardId,
  medalAwardOf,
  MEDALS,
  medalsFrom,
  nextMedalTier,
  type FinishedPlay,
  type MedalId,
} from '@t10/domain'

const DAY = '2026-12-01'
let n = 0
const hit = (questionId = `q${++n}`, categoryId = 'film') => ({
  questionId,
  categoryId,
  rank: 3 as number | null,
  lost: 0,
})
const miss = () => ({ ...hit(), rank: null })
const round = (
  answers: ReturnType<typeof hit>[],
  more: Partial<FinishedPlay> = {},
): FinishedPlay => ({
  mode: 'unlimited',
  timing: 'timed',
  difficulty: 'mixed',
  dateKey: null,
  finishedAt: ++n * 1000,
  score: 0,
  answers,
  ...more,
})
const count = (plays: FinishedPlay[], id: MedalId) =>
  medalsFrom(plays).counts.find((c) => c.id === id)?.count
const earned = (plays: FinishedPlay[]) => [...medalsFrom(plays).earned.keys()]
const many = (length: number, make: () => FinishedPlay) => Array.from({ length }, make)

describe('the medals', () => {
  it('one for each category, and four about none', () => {
    expect(MEDALS.flatMap((m) => m.category ?? [])).toEqual(categories.map((c) => c.id))
    expect(MEDALS).toHaveLength(17)
    expect(new Set(MEDALS.map((m) => m.name)).size).toBe(17)
  })

  it('every tier takes more than the last, and is stored under an id the database accepts', () => {
    for (const m of MEDALS) {
      expect([...m.targets].sort((a, b) => a - b)).toEqual(m.targets)
      expect(new Set(m.targets).size).toBe(5)
      for (const tier of MEDAL_TIERS) {
        const id = medalAwardId(m.id, tier)
        expect(id).toMatch(/^[a-z0-9-]{1,40}$/)
        expect(medalAwardOf(id)).toEqual({ medal: m, tier })
        expect(ACHIEVEMENTS.some((a) => a.id === id)).toBe(false)
      }
    }
    expect(medalAwardOf('ten-pointer')).toBeUndefined()
  })
})

describe('medalsFrom', () => {
  it('counts nothing for no rounds, a Relaxed round or a miss', () => {
    const plays = [round([hit()], { timing: 'relaxed' }), round([miss()])]
    for (const c of medalsFrom([]).counts) expect(c.count).toBe(0)
    for (const c of medalsFrom(plays).counts) expect(c.count).toBe(0)
  })

  it('a category medal: 25 Top 10 answers in it, over a Daily, a catch-up and Unlimited', () => {
    const plays = [
      ...many(12, () => round([hit()], { mode: 'daily', dateKey: DAY })),
      ...many(6, () => round([hit()], { mode: 'catchup', dateKey: DAY })),
      ...many(6, () => round([hit(), hit(undefined, 'art')])),
    ]
    expect(count(plays, 'film')).toBe(24)
    expect(count(plays, 'art')).toBe(6)
    expect(earned(plays)).not.toContain('medal-film-bronze')
    const last = round([hit()])
    expect(medalsFrom([...plays, last]).earned.get('medal-film-bronze')).toBe(last.finishedAt)
  })

  it('the same question counts for its category again only after 30 days', () => {
    const at = (finishedAt: number) => round([hit('same')], { finishedAt })
    expect(count([at(0), at(MEDAL_REPEAT_MS - 1)], 'film')).toBe(1)
    expect(count([at(0), at(MEDAL_REPEAT_MS)], 'film')).toBe(2)
    // From when it last counted, so answering it every day doesn't put it off for ever.
    const daily = Array.from({ length: 61 }, (_, i) => at((i * MEDAL_REPEAT_MS) / 30))
    expect(count(daily, 'film')).toBe(3)
  })

  it('missing a question and finding it soon after counts', () => {
    expect(count([round([{ ...hit('x'), rank: null }]), round([hit('x')])], 'film')).toBe(1)
  })

  it('Top 10 answers counts every one, as Hundred up does', () => {
    expect(count([round([hit('x')]), round([hit('x')])], 'top-10-answers')).toBe(2)
  })

  it('a category this build has no medal for still counts as a Top 10 answer', () => {
    const plays = [round([hit('x', 'a-new-one')])]
    expect(count(plays, 'top-10-answers')).toBe(1)
    // Not mixed up with a medal that isn't about a category.
    expect(count([round([hit('x', 'dailies')])], 'dailies')).toBe(0)
  })

  it('Six for six: rounds with all six', () => {
    const six = () => round(Array.from({ length: 6 }, () => hit()))
    expect(count([six(), round([hit()]), six()], 'six-for-six')).toBe(2)
    expect(earned([six(), six()])).toEqual([])
    expect(earned([six(), six(), six()])).toEqual(['medal-six-for-six-bronze'])
  })

  it('Dailies: days, not levels, and never a catch-up', () => {
    const on = (dateKey: string, mode: 'daily' | 'catchup' = 'daily') =>
      round([miss()], { mode, dateKey })
    const plays = [on(DAY), on(DAY), on(addDays(DAY, 1)), on(addDays(DAY, 2), 'catchup')]
    expect(count(plays, 'dailies')).toBe(2)
  })

  it('League wins: one for each, earned when the week was final', () => {
    const { counts, earned: tiers } = medalsFrom([], [9, 5])
    expect(counts).toContainEqual({ id: 'league-wins', count: 2 })
    expect([...tiers]).toEqual([['medal-league-wins-bronze', 9]])
  })

  it('one round past two targets earns both tiers', () => {
    const plays = many(2, () => round(Array.from({ length: 150 }, () => hit())))
    expect(earned(plays)).toEqual([
      'medal-top-10-answers-bronze',
      'medal-film-bronze',
      'medal-film-silver',
      'medal-top-10-answers-silver',
      'medal-film-gold',
    ])
  })

  it('the same rounds in any order give the same answer', () => {
    const plays = many(30, () => round([hit()]))
    expect(medalsFrom(plays.toReversed())).toEqual(medalsFrom(plays))
  })
})

describe('nextMedalTier', () => {
  const film = MEDALS.find((m) => m.id === 'film')!
  it('is Bronze first, then the one above, and nothing after Diamond', () => {
    expect(nextMedalTier(film, null)).toEqual({ tier: 'bronze', target: 25 })
    expect(nextMedalTier(film, 'gold')).toEqual({ tier: 'platinum', target: 500 })
    expect(nextMedalTier(film, 'diamond')).toBeNull()
  })
})

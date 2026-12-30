import { describe, expect, it } from 'vitest'
import { categories } from '@t10/content/categories'
import {
  ACHIEVEMENTS,
  achievementProgress,
  addDays,
  earnedAchievements,
  rarestAchievement,
  type AchievementAnswer,
  type AchievementId,
  type FinishedPlay,
} from '@t10/domain'

const DAY = '2026-12-01'
let n = 0
const hit = (rank: number, more: Partial<AchievementAnswer> = {}): AchievementAnswer => ({
  questionId: `q${++n}`,
  categoryId: 'geography',
  rank,
  lost: 0,
  ...more,
})
const miss = (more: Partial<AchievementAnswer> = {}) => ({ ...hit(1, more), rank: null })

/** A finished round. Its score is worked out from the answers, and it finishes after every earlier one. */
function round(answers: AchievementAnswer[], more: Partial<FinishedPlay> = {}): FinishedPlay {
  return {
    mode: 'unlimited',
    timing: 'timed',
    difficulty: 'easy',
    dateKey: null,
    finishedAt: ++n * 1000,
    score: answers.reduce((sum, a) => sum + (a.rank ?? 0) - a.lost, 0),
    answers,
    ...more,
  }
}
const daily = (dateKey: string, more: Partial<FinishedPlay> = {}) =>
  round([miss()], { mode: 'daily', dateKey, ...more })
const has = (plays: FinishedPlay[], id: AchievementId) => earnedAchievements(plays).has(id)
const run = (from: string, days: number) =>
  Array.from({ length: days }, (_, i) => daily(addDays(from, i)))

describe('the list', () => {
  it('has 37, each with its own id and name', () => {
    expect(ACHIEVEMENTS).toHaveLength(37)
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(37)
    expect(new Set(ACHIEVEMENTS.map((a) => a.name)).size).toBe(37)
  })

  it('never says a player should hurry, come back or lose out', () => {
    for (const a of ACHIEVEMENTS)
      expect(`${a.how} ${a.message}`).not.toMatch(/hurry|don't lose|last chance|tomorrow|only \d/i)
  })
})

describe('rarestAchievement', () => {
  it('ranks every achievement', () => {
    for (const { id } of ACHIEVEMENTS) expect(rarestAchievement([id])).toBe(id)
    expect(rarestAchievement(ACHIEVEMENTS.map((a) => a.id))).toBe('full-circle')
    expect(rarestAchievement([])).toBeUndefined()
  })
})

describe('what counts', () => {
  it('nothing for no rounds, and Off the mark for the first', () => {
    expect(earnedAchievements([]).size).toBe(0)
    expect([...earnedAchievements([round([miss()])]).keys()]).toEqual(['off-the-mark'])
  })

  it('a Relaxed round earns nothing', () => {
    expect(earnedAchievements([round([hit(10)], { timing: 'relaxed' })]).size).toBe(0)
  })

  it('a catch-up earns for its answers, never for days or streaks', () => {
    const plays = Array.from({ length: 7 }, (_, i) =>
      round([hit(10)], { mode: 'catchup', dateKey: addDays(DAY, i) }),
    )
    expect(has(plays, 'ten-pointer')).toBe(true)
    expect(has(plays, 'high-five')).toBe(false)
    expect(has(plays, 'warming-up')).toBe(false)
  })

  it('is earned when the round that did it finished, whatever order the rounds come in', () => {
    const first = round([miss()])
    const second = round([hit(1)])
    const third = round([hit(1)])
    const earned = earnedAchievements([third, first, second])
    expect(earned.get('off-the-mark')).toBe(first.finishedAt)
    expect(earned.get('top-of-the-list')).toBe(second.finishedAt)
  })
})

describe('Getting going', () => {
  it('Daily Triple: all three levels of the same Daily, on the day', () => {
    const easy = daily(DAY)
    const medium = daily(DAY, { difficulty: 'medium' })
    const hard = daily(DAY, { difficulty: 'hard' })
    expect(has([easy, medium, hard], 'daily-triple')).toBe(true)
    expect(has([easy, medium, { ...hard, dateKey: addDays(DAY, 1) }], 'daily-triple')).toBe(false)
    expect(has([easy, medium, { ...hard, mode: 'catchup' }], 'daily-triple')).toBe(false)
  })

  it('Branching out: scoring, not only playing, in 5 categories', () => {
    const cats = categories.map((c) => c.id)
    const four = cats.slice(0, 4).map((categoryId) => hit(1, { categoryId }))
    expect(has([round([...four, miss({ categoryId: 'art' })])], 'branching-out')).toBe(false)
    expect(has([round([...four, hit(1, { categoryId: 'art' })])], 'branching-out')).toBe(true)
  })

  it('All-rounder: the 13 categories at launch, so a new one never moves it', () => {
    const all = categories.map(({ id }) => hit(1, { categoryId: id }))
    const plays = [round(all.slice(0, 6)), round(all.slice(6, 12))]
    expect(has([...plays, round([hit(1, { categoryId: 'a-new-one' })])], 'all-rounder')).toBe(false)
    expect(has([...plays, round(all.slice(12))], 'all-rounder')).toBe(true)
  })
})

describe('Great answers', () => {
  it('Top of the list and Ten-pointer: a #1 and a #10', () => {
    expect(has([round([hit(2)])], 'top-of-the-list')).toBe(false)
    expect(has([round([hit(1)])], 'top-of-the-list')).toBe(true)
    expect(has([round([hit(9)])], 'ten-pointer')).toBe(false)
    expect(has([round([hit(10)])], 'ten-pointer')).toBe(true)
  })

  it('All ten strands: one at every place, over any rounds', () => {
    const plays = [
      round([1, 2, 3, 4, 5, 6].map((r) => hit(r))),
      round([7, 8, 9].map((r) => hit(r))),
    ]
    expect(has(plays, 'all-ten-strands')).toBe(false)
    expect(has([...plays, round([hit(10)])], 'all-ten-strands')).toBe(true)
  })

  it('Hundred up: 100 Top 10 answers', () => {
    const plays = Array.from({ length: 99 }, () => round([hit(3)]))
    expect(has(plays, 'hundred-up')).toBe(false)
    expect(has([...plays, round([hit(3)])], 'hundred-up')).toBe(true)
  })

  it('Second time lucky: a question that scored nothing before', () => {
    const q = { questionId: 'the-same' }
    expect(has([round([hit(3, q)]), round([hit(3, q)])], 'second-time-lucky')).toBe(false)
    expect(has([round([hit(3, q)]), round([miss(q)])], 'second-time-lucky')).toBe(false)
    expect(has([round([miss(q)]), round([hit(3, q)])], 'second-time-lucky')).toBe(true)
  })
})

describe('Great rounds', () => {
  it('Six for six: all six questions score', () => {
    const six = Array.from({ length: 6 }, () => hit(1))
    expect(has([round([...six.slice(1), miss()])], 'six-for-six')).toBe(false)
    expect(has([round(six)], 'six-for-six')).toBe(true)
  })

  it.each([
    ['easy-does-it', 'easy', 33],
    ['happy-medium', 'medium', 25],
    ['hard-to-beat', 'hard', 18],
  ] as const)('%s: from %s %i', (id, difficulty, score) => {
    expect(has([round([hit(1)], { difficulty, score: score - 1 })], id)).toBe(false)
    expect(has([round([hit(1)], { difficulty, score })], id)).toBe(true)
    expect(has([round([hit(1)], { difficulty: 'mixed', score })], id)).toBe(false)
  })

  const six = (rank = 1) => Array.from({ length: 6 }, () => hit(rank))
  const five = () => [...six().slice(1), miss()]
  const times = (count: number, answers = six) =>
    Array.from({ length: count }, () => round(answers()))

  it('Perfect ten: the #10 on all six questions', () => {
    expect(has([round([...six(10).slice(1), hit(9)])], 'perfect-ten')).toBe(false)
    expect(has([round(six(10).slice(1))], 'perfect-ten')).toBe(false)
    expect(has([round(six(10))], 'perfect-ten')).toBe(true)
  })

  it.each([
    ['unstoppable', 3],
    ['consistent-genius', 5],
  ] as const)('%s: six for six in %i rounds in a row', (id, count) => {
    expect(has(times(count - 1), id)).toBe(false)
    expect(has([...times(count - 1), round(five()), round(six())], id)).toBe(false)
    expect(has(times(count), id)).toBe(true)
  })

  it('a Relaxed round neither adds to a run of rounds nor breaks it', () => {
    const relaxed = round(five(), { timing: 'relaxed' })
    expect(has([...times(2), relaxed, ...times(1)], 'unstoppable')).toBe(true)
    expect(has([...times(2), { ...relaxed, answers: six() }], 'unstoppable')).toBe(false)
  })

  it('Redemption: six for six in the round straight after one that scored 0', () => {
    const zero = () => round([miss()])
    expect(has([round(six())], 'redemption')).toBe(false)
    expect(has([zero(), round(five()), round(six())], 'redemption')).toBe(false)
    expect(has([round(six()), zero()], 'redemption')).toBe(false)
    expect(has([zero(), zero(), round(six())], 'redemption')).toBe(true)
  })

  it('Bounce back: points on Hard after a miss took the score to 0', () => {
    const hard = { difficulty: 'hard' } as const
    expect(has([round([hit(5), miss({ lost: 5 })], hard)], 'bounce-back')).toBe(false)
    // A miss with no points to lose takes nothing.
    expect(has([round([miss(), hit(5)], hard)], 'bounce-back')).toBe(false)
    expect(has([round([hit(5), miss({ lost: 5 }), hit(2)], hard)], 'bounce-back')).toBe(true)
  })
})

describe('Going the distance', () => {
  it.each([
    ['the-centurion', 100],
    ['tengle-veteran', 500],
    ['tengle-immortal', 1000],
  ] as const)('%s: %i rounds with a scoring answer', (id, count) => {
    const plays = Array.from({ length: count - 1 }, () => round([hit(3), miss()]))
    expect(has([...plays, round([miss()])], id)).toBe(false)
    expect(has([...plays, round([hit(3)])], id)).toBe(true)
  })

  it('a round whose score a miss on Hard took still counts: they answered', () => {
    const plays = Array.from({ length: 100 }, () =>
      round([hit(5), miss({ lost: 5 })], { difficulty: 'hard' }),
    )
    expect(has(plays, 'the-centurion')).toBe(true)
  })

  it('Thousand club: 1,000 Top 10 answers', () => {
    const plays = Array.from({ length: 199 }, () => round([1, 2, 3, 4, 5].map((r) => hit(r))))
    expect(has([...plays, round([1, 2, 3, 4].map((r) => hit(r)))], 'thousand-club')).toBe(false)
    expect(has([...plays, round([1, 2, 3, 4, 5].map((r) => hit(r)))], 'thousand-club')).toBe(true)
  })
})

describe('unusual rounds', () => {
  it('a round given up with nothing answered counts as finished and nothing more', () => {
    const plays = [round(Array.from({ length: 6 }, () => miss()))]
    expect([...earnedAchievements(plays).keys()]).toEqual(['off-the-mark'])
  })

  it('a Hard round wiped out under the old rule keeps its answers, not its score (ADR-0035)', () => {
    const wiped = round([hit(10), miss()], { difficulty: 'hard', score: 0 })
    expect([...earnedAchievements([wiped]).keys()]).toEqual(['off-the-mark', 'ten-pointer'])
  })

  it('a score wiped twice still counts as bouncing back, and Easy and Medium never do', () => {
    const answers = [hit(5), miss({ lost: 5 }), hit(3), miss({ lost: 3 }), hit(1)]
    expect(has([round(answers, { difficulty: 'hard' })], 'bounce-back')).toBe(true)
    expect(has([round(answers, { difficulty: 'medium' })], 'bounce-back')).toBe(false)
  })

  it('missing and then finding a question in one round is not a second time', () => {
    const q = { questionId: 'twice' }
    expect(has([round([hit(3, q), hit(4)])], 'second-time-lucky')).toBe(false)
  })

  it('a Daily finished after midnight counts for the day it began', () => {
    const late = [daily(addDays(DAY, 1)), daily(addDays(DAY, 2)), daily(DAY)]
    expect(earnedAchievements(late).get('warming-up')).toBe(late[2]?.finishedAt)
  })

  it('one more round never takes an achievement away', () => {
    const plays = [
      ...run(DAY, 8),
      round([hit(10), miss()], { difficulty: 'hard', score: 0 }),
      round(
        Array.from({ length: 6 }, (_, i) => hit(i + 5)),
        { difficulty: 'hard' },
      ),
      daily(addDays(DAY, 12)),
    ]
    let before: AchievementId[] = []
    plays.forEach((_, i) => {
      const now = [...earnedAchievements(plays.slice(0, i + 1)).keys()]
      expect(now).toEqual(expect.arrayContaining(before))
      before = now
    })
    expect(before.length).toBeGreaterThan(6)
  })
})

describe('Turning up', () => {
  it.each([
    ['high-five', 5],
    ['regular', 25],
    ['old-hand', 100],
  ] as const)('%s: a Daily on %i days, however far apart', (id, days) => {
    const apart = Array.from({ length: days }, (_, i) => daily(addDays(DAY, i * 4)))
    expect(has(apart.slice(1), id)).toBe(false)
    expect(has(apart, id)).toBe(true)
  })

  it('three levels on one day are one day', () => {
    const plays = run(DAY, 4).flatMap((p) => [p, { ...p, difficulty: 'hard' as const }])
    expect(has(plays, 'high-five')).toBe(false)
  })

  it.each([
    ['warming-up', 3],
    ['on-a-roll', 7],
    ['blazing', 14],
    ['in-full-flow', 30],
    ['inferno', 60],
    ['eternal-flame', 100],
    ['full-circle', 365],
  ] as const)('%s: a %i-day streak', (id, days) => {
    expect(has(run(DAY, days - 1), id)).toBe(false)
    expect(has(run(DAY, days), id)).toBe(true)
  })

  it('a covered day keeps the streak going and is not counted (ADR-0044)', () => {
    const gap = [DAY, addDays(DAY, 2)].map((d) => daily(d))
    expect(has(gap, 'warming-up')).toBe(false)
    expect(has([...gap, daily(addDays(DAY, 3))], 'warming-up')).toBe(true)
  })
})

describe('achievementProgress', () => {
  it('gives totals only, never streaks, and stops at the target', () => {
    const progress = achievementProgress([
      ...run(DAY, 6),
      round([hit(1), hit(2, { categoryId: 'art' }), hit(2)]),
    ])
    expect(Object.fromEntries(progress.map((p) => [p.id, [p.current, p.target]]))).toEqual({
      'branching-out': [2, 5],
      'all-rounder': [2, 13],
      'all-ten-strands': [2, 10],
      'hundred-up': [3, 100],
      'thousand-club': [3, 1000],
      'high-five': [5, 5],
      regular: [6, 25],
      'old-hand': [6, 100],
      // The six Dailies scored nothing.
      'the-centurion': [1, 100],
      'tengle-veteran': [1, 500],
      'tengle-immortal': [1, 1000],
    })
  })
})

import { describe, expect, it } from 'vitest'
import { seedErrors, seedQuestions, SEED_DAILY_STATUSES } from '../data/seedQuestions'
import { parseQuestions } from '@t10/domain/question.schema'
import {
  addDays,
  computeStats,
  createRound,
  dailyKeyFromInstant,
  getDaily,
  matchAnswer,
  pointsForRank,
  remainingMs,
  resumeRound,
  roundReducer,
  roundScore,
  toFinalRecords,
  selectDailyIds,
  toRoundResult,
  toSnapshot,
  type Question,
  type RoundConfig,
  type RoundResult,
} from '@t10/domain'

const q = (id: string) => {
  const found = seedQuestions.find((x) => x.id === id)
  if (!found) throw new Error(id)
  return found
}
const states = q('geo-us-states-by-total-area')
const bodies = q('sci-largest-solar-system-bodies-by-diameter')

describe('seed loader', () => {
  it('loads the seed without errors', () => {
    expect(seedErrors).toEqual([])
    expect(seedQuestions).toHaveLength(1318)
  })
  it('reports bad items individually', () => {
    const r = parseQuestions([{ id: 'x' }, states, states])
    expect(r.questions).toHaveLength(1)
    expect(r.errors.map((e) => e.index)).toEqual([0, 2])
  })
})

describe('matchAnswer', () => {
  const table: [string, string, string, number | null][] = [
    ['geo-us-states-by-total-area', 'alaska', 'exact', 1],
    ['geo-us-states-by-total-area', '  ALASKA ', 'exact', 1],
    ['geo-us-states-by-total-area', 'TX', 'alias', 2],
    ['geo-us-states-by-total-area', 'new mexico', 'exact', 5],
    ['geo-us-states-by-total-area', 'newmexico', 'exact', 5],
    ['geo-us-states-by-total-area', 'Calfornia', 'fuzzy', 3],
    ['geo-us-states-by-total-area', 'Colorodo', 'fuzzy', 8],
    ['geo-us-states-by-total-area', 'Michigan', 'extra', 11],
  ]
  it.each(table)('%s: "%s" -> %s', (id, input, via, rank) => {
    const r = matchAnswer(input, q(id))
    expect(r.kind === 'ranked' || r.kind === 'extra').toBe(true)
    if (r.kind === 'ranked' || r.kind === 'extra') {
      expect(r.via).toBe(via === 'extra' ? 'exact' : via)
      expect(r.rank).toBe(rank)
    }
  })

  it.each(['Arkansas', 'Oregano', 'Wyomin g x', 'united', '', 'Dario', 'Tex'])(
    'rejects "%s" for states',
    (input) => {
      expect(matchAnswer(input, states).kind).toBe('none')
    },
  )

  it('accepts one-edit typos on 5+ letter answers', () => {
    expect(matchAnswer('Alask', states).kind).toBe('ranked')
    expect(matchAnswer('Jupite', bodies).kind).toBe('ranked')
  })

  it('does no fuzzy matching on short or numeric input', () => {
    expect(matchAnswer('Jx', bodies).kind).toBe('none')
    expect(matchAnswer('42', bodies).kind).toBe('none')
  })

  it('blocks first-character changes and respects fuzzy off', () => {
    const base = states.answers[0] as Question['answers'][number]
    const fake: Question = {
      ...states,
      answers: [
        { ...base, canonical: 'Mario', aliases: [], fuzzy: 'default' },
        ...states.answers.slice(1),
      ],
      extraAnswers: [],
    }
    expect(matchAnswer('Dario', fake).kind).toBe('none')
    expect(matchAnswer('Marioo', fake).kind).toBe('ranked')
    const off: Question = {
      ...fake,
      answers: [
        { ...base, canonical: 'Mario', aliases: [], fuzzy: 'off' },
        ...states.answers.slice(1),
      ],
    }
    expect(matchAnswer('Marioo', off).kind).toBe('none')
  })

  it('Austria cannot reach Australia', () => {
    const fake: Question = {
      ...states,
      answers: states.answers.map((a, i) =>
        i === 0 ? { ...a, canonical: 'Australia', aliases: [] } : a,
      ),
    }
    expect(matchAnswer('Austria', fake).kind).toBe('none')
  })

  it('digit runs must match exactly', () => {
    const base = states.answers[0] as Question['answers'][number]
    const fake: Question = {
      ...states,
      answers: [{ ...base, canonical: 'Rocky 2', aliases: [] }, ...states.answers.slice(1)],
    }
    expect(matchAnswer('Rocky 3', fake).kind).toBe('none')
    expect(matchAnswer('rockey 2', fake).kind).toBe('ranked')
  })

  it('returns ambiguous when two entries are in range', () => {
    const [a, b] = states.answers as [Question['answers'][number], Question['answers'][number]]
    const fake: Question = {
      ...states,
      answers: [
        { ...a, canonical: 'Bolton', aliases: [] },
        { ...b, canonical: 'Boston', aliases: [] },
        ...states.answers.slice(2),
      ],
    }
    expect(matchAnswer('Boxton', fake).kind).toBe('ambiguous')
    expect(matchAnswer('Boston', fake).kind).toBe('ranked')
  })
})

describe('scoring', () => {
  it.each([
    [1, 1],
    [10, 10],
    [0, 0],
    [11, 0],
    [-1, 0],
    [2.5, 0],
  ])('rank %s -> %s', (rank, pts) => {
    expect(pointsForRank(rank)).toBe(pts)
  })
})

describe('round reducer', () => {
  const config = (over: Partial<RoundConfig> = {}): RoundConfig => ({
    roundId: 'r1',
    mode: 'daily',
    dateKey: '2026-12-08',
    difficulty: 'easy',
    timing: 'timed',
    questions: [states, bodies, q('hist-longest-lived-us-presidents')],
    ...over,
  })
  const start = (c = config()) => roundReducer(createRound(c), { type: 'START', now: 1000 })

  it('derives the deadline and scores answers', () => {
    let s = start()
    expect(s.endsAt).toBe(181_000)
    expect(remainingMs(s, 31_000)).toBe(150_000)
    s = roundReducer(s, { type: 'SUBMIT', text: 'Texas', now: 2000 })
    s = roundReducer(s, { type: 'SKIP', now: 3000 })
    s = roundReducer(s, { type: 'SUBMIT', text: 'nonsense', now: 4000 })
    s = roundReducer(s, { type: 'CONTINUE', now: 4000 }) // no second guess
    // The skipped question comes back while time remains.
    expect(s.phase).toBe('playing')
    expect(s.current).toBe(1)
    s = roundReducer(s, { type: 'SUBMIT', text: 'nonsense', now: 5000 })
    s = roundReducer(s, { type: 'CONTINUE', now: 5000 })
    expect(s.phase).toBe('finished')
    expect(s.endReason).toBe('completed')
    expect(roundScore(s)).toBe(2)
    expect(toFinalRecords(s).map((r) => r.result.kind)).toEqual(['ranked', 'none', 'none'])
    expect(toRoundResult(s)?.maxScore).toBe(30)
  })

  it('ignores blank submits and early expiry', () => {
    const s = start()
    expect(roundReducer(s, { type: 'SUBMIT', text: '  ', now: 2000 })).toBe(s)
    expect(roundReducer(s, { type: 'EXPIRE', now: 180_999 })).toBe(s)
  })

  it('auto-submits the draft on expiry and leaves the rest unanswered', () => {
    let s = start()
    s = roundReducer(s, { type: 'SET_DRAFT', text: 'alaska' })
    s = roundReducer(s, { type: 'EXPIRE', now: 181_500 })
    expect(s.phase).toBe('finished')
    expect(s.endReason).toBe('expired')
    expect(toFinalRecords(s).map((r) => [r.points, r.result.kind])).toEqual([
      [1, 'ranked'],
      [0, 'unanswered'],
      [0, 'unanswered'],
    ])
    expect(s.finishedAt).toBe(181_000)
  })

  it('treats a late submit as expiry carrying that text', () => {
    const s = roundReducer(start(), { type: 'SUBMIT', text: 'Texas', now: 190_000 })
    expect(s.endReason).toBe('expired')
    expect(roundScore(s)).toBe(2)
  })

  it('relaxed rounds have no deadline', () => {
    let s = start(config({ timing: 'relaxed' }))
    expect(s.endsAt).toBeNull()
    expect(remainingMs(s, 1e12)).toBeNull()
    s = roundReducer(s, { type: 'EXPIRE', now: 1e12 })
    expect(s.phase).toBe('playing')
  })

  describe('resume', () => {
    const base = () => {
      let s = start()
      s = roundReducer(s, { type: 'SUBMIT', text: 'Alaska', now: 2000 })
      s = roundReducer(s, { type: 'CONTINUE', now: 2000 })
      s = roundReducer(s, { type: 'SET_DRAFT', text: 'jupiter' })
      return toSnapshot(s)!
    }
    it('keeps the true remaining time', () => {
      const out = resumeRound(base(), config().questions, 31_000)
      expect(out.kind).toBe('resumed')
      if (out.kind === 'resumed') {
        expect(remainingMs(out.state, 31_000)).toBe(150_000)
        expect(out.state.draft).toBe('jupiter')
        expect(out.state.slots.filter((s) => s.status === 'answered')).toHaveLength(1)
      }
    })
    it('finalises an expired daily and scores the saved draft', () => {
      const out = resumeRound(base(), config().questions, 190_000)
      expect(out.kind).toBe('finalised')
      if (out.kind === 'finalised') expect(roundScore(out.state)).toBe(3)
    })
    it('discards an expired unlimited round', () => {
      const snap = { ...base(), mode: 'unlimited' as const }
      expect(resumeRound(snap, config().questions, 190_000).kind).toBe('discarded')
    })
    it('rejects mismatched questions', () => {
      expect(resumeRound(base(), [bodies], 2000).kind).toBe('invalid')
    })
  })
})

describe('daily selection', () => {
  const opts = { statuses: SEED_DAILY_STATUSES }
  it('is deterministic and independent of bank order', () => {
    const a = selectDailyIds('2026-12-08', seedQuestions, opts)
    const b = selectDailyIds('2026-12-08', [...seedQuestions].reverse(), opts)
    expect(a).toEqual(b)
    expect(selectDailyIds('2026-12-09', seedQuestions, opts)).not.toEqual(a)
  })

  it('gives Easy only easy questions and Medium and Hard the rest, none twice a day (ADR-0032)', () => {
    const ids = selectDailyIds('2026-12-08', seedQuestions, opts)
    for (const d of ['easy', 'medium', 'hard'] as const) {
      expect(ids[d]).toHaveLength(6)
      expect(new Set(ids[d]).size).toBe(6)
    }
    expect(new Set([...ids.easy, ...ids.medium, ...ids.hard]).size).toBe(18)
    const label = new Map(seedQuestions.map((q) => [q.id, q.difficulty]))
    const seen = { easy: new Set(), medium: new Set(), hard: new Set() }
    for (let day = 1; day <= 28; day++) {
      const key = `2027-02-${String(day).padStart(2, '0')}`
      const day6 = selectDailyIds(key, seedQuestions, opts)
      for (const d of ['easy', 'medium', 'hard'] as const)
        for (const id of day6[d]) seen[d].add(label.get(id))
    }
    expect([...seen.easy]).toEqual(['easy'])
    // Medium and Hard share one pool, so each uses both labels.
    expect([...seen.medium].sort()).toEqual(['hard', 'medium'])
    expect([...seen.hard].sort()).toEqual(['hard', 'medium'])
  })

  it('repeats an easy question before giving Easy a harder one, and borrows only when it must', () => {
    const q = (id: string, difficulty: Question['difficulty']): Question => ({
      ...states,
      id,
      difficulty,
      verification: { approvalStatus: 'verified', lastVerifiedOn: '2026-12-01' },
    })
    const easy = Array.from({ length: 6 }, (_, i) => q(`e${i}`, 'easy'))
    const hard = Array.from({ length: 20 }, (_, i) => q(`h${i}`, 'hard'))
    const resting = new Set(easy.map((x) => x.id))
    const day = selectDailyIds('2026-12-08', [...easy, ...hard], { exclude: resting })
    expect([...day.easy].sort()).toEqual([...resting].sort())
    const short = selectDailyIds('2026-12-08', [...easy.slice(0, 4), ...hard])
    expect(short.easy).toHaveLength(6)
    expect(short.easy.filter((id) => id.startsWith('e'))).toHaveLength(4)
  })

  it('does not reuse across rounds when the bank is big enough', () => {
    const big: Question[] = []
    for (const d of ['easy', 'medium', 'hard'] as const) {
      for (let i = 0; i < 7; i++) {
        big.push({
          ...states,
          id: `q-${d}-${i}`,
          difficulty: d,
          categoryId: `cat-${i}`,
          verification: { approvalStatus: 'verified', lastVerifiedOn: '2026-12-01' },
          sources: states.sources,
        })
      }
    }
    const ids = selectDailyIds('2026-12-08', big)
    expect(new Set([...ids.easy, ...ids.medium, ...ids.hard]).size).toBe(18)
  })

  it('returns nothing when no question is eligible', () => {
    const drafts = seedQuestions.filter((q) => q.verification.approvalStatus !== 'verified')
    expect(selectDailyIds('2026-12-08', drafts).easy).toEqual([])
  })

  it('prefers the schedule and falls back otherwise', () => {
    const ids = selectDailyIds('2026-12-08', seedQuestions, opts)
    const refs = (list: string[]) => list.map((id) => ({ id, contentVersion: 1 }))
    const schedule = {
      '2026-12-08': { easy: refs(ids.easy), medium: refs(ids.medium), hard: refs(ids.hard) },
    }
    expect(getDaily('2026-12-08', seedQuestions, schedule, opts).source).toBe('schedule')
    const fb = getDaily('2026-12-09', seedQuestions, schedule, opts)
    expect(fb.source).toBe('fallback')
    expect(fb.rounds.easy).toHaveLength(6)
    expect(() => getDaily('2026-02-30', seedQuestions, schedule)).toThrow()
  })
})

describe('dates and stats', () => {
  it('handles month and DST boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29')
    expect(dailyKeyFromInstant(Date.UTC(2026, 11, 7, 23, 59))).toBe('2026-12-07')
  })

  const result = (over: Partial<RoundResult>): RoundResult => ({
    roundId: 'x',
    mode: 'daily',
    dateKey: '2026-12-01',
    difficulty: 'easy',
    timing: 'timed',
    durationMs: 60_000,
    startedAt: 0,
    finishedAt: 1,
    endReason: 'completed',
    score: 10,
    maxScore: 60,
    questionIds: [],
    records: [],
    ...over,
  })

  it('counts a streak as at least one Daily round per Daily key', () => {
    const h = [
      result({ dateKey: '2026-12-05' }),
      result({ dateKey: '2026-12-05', difficulty: 'hard' }),
      result({ dateKey: '2026-12-06' }),
      result({ dateKey: '2026-12-07', mode: 'unlimited' }),
    ]
    expect(computeStats(h, '2026-12-06').daily).toMatchObject({
      currentStreak: 2,
      longestStreak: 2,
      playedToday: true,
    })
    expect(computeStats(h, '2026-12-07').daily).toMatchObject({
      currentStreak: 2,
      playedToday: false,
    })
    expect(computeStats(h, '2026-12-08').daily.currentStreak).toBe(2)
    expect(computeStats(h, '2026-12-09').daily.currentStreak).toBe(0)
  })

  it('aggregates scores and excludes relaxed rounds from score stats', () => {
    const h = [
      result({ score: 20 }),
      result({ score: 40, dateKey: '2026-12-02' }),
      result({ score: 60, timing: 'relaxed' }),
    ]
    const s = computeStats(h, '2026-12-02')
    expect(s).toMatchObject({ rounds: 3, relaxedRounds: 1, averageScore: 30, bestScore: 40 })
    expect(s.byDifficulty.easy.rounds).toBe(2)
    expect(computeStats([], '2026-12-02').daily.currentStreak).toBe(0)
  })
})

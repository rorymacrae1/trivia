import { describe, expect, it } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import {
  addDays,
  computeDailyStats,
  computeStats,
  createRound,
  dailyKeyFromInstant,
  pointsForResult,
  roundReducer,
  roundScore,
  toFinalRecords,
  toRoundResult,
  type Question,
  type RoundConfig,
  type RoundResult,
  type RoundState,
} from '@t10/domain'

const byId = (id: string) => seedQuestions.find((x) => x.id === id) as Question
const six = [
  'geo-us-states-by-total-area',
  'sci-largest-solar-system-bodies-by-diameter',
  'hist-longest-lived-us-presidents',
  'film-highest-grossing-films-worldwide',
  'geo-highest-mountains-by-elevation',
  'sport-nba-career-points-leaders',
].map(byId)

const config = (over: Partial<RoundConfig> = {}): RoundConfig => ({
  roundId: 'daily-easy',
  mode: 'daily',
  dateKey: '2026-12-08',
  difficulty: 'easy',
  timing: 'timed',
  questions: six,
  ...over,
})
const start = (c = config()) => roundReducer(createRound(c), { type: 'START', now: 0 })
// Ends the rest after the answer at once (0 ms credited); the rest has its own suite (round-rest.test.ts).
const submit = (s: RoundState, text: string, now: number) =>
  roundReducer(roundReducer(s, { type: 'SUBMIT', text, now }), { type: 'CONTINUE', now })

describe('round: 6 questions on a difficulty clock', () => {
  it('scores each answer by its position and completes after six', () => {
    let s = start()
    // Positions: Alaska 1, Jupiter 2, Gerald Ford 3, No Way Home 7, Lhotse 4, LeBron James 1
    for (const [i, a] of [
      'Alaska',
      'Jupiter',
      'Gerald Ford',
      'No Way Home',
      'Lhotse',
      'LeBron James',
    ].entries()) {
      s = submit(s, a, 1000 * (i + 1))
    }
    expect(s.phase).toBe('finished')
    expect(s.endReason).toBe('completed')
    expect(toFinalRecords(s).map((r) => r.points)).toEqual([1, 2, 3, 7, 4, 1])
    expect(roundScore(s)).toBe(18)
    expect(toRoundResult(s)?.maxScore).toBe(60)
  })

  it('answers lock: a submitted question cannot be answered again', () => {
    let s = start()
    s = submit(s, 'Alaska', 1000)
    const before = s.slots[0]
    s = submit(s, 'Texas', 2000)
    expect(s.slots[0]).toEqual(before)
    expect(s.slots.filter((x) => x.status === 'answered')).toHaveLength(2)
  })

  it('advances automatically to the next question after each submit', () => {
    let s = start()
    expect(s.current).toBe(0)
    s = submit(s, 'nonsense', 1000)
    expect(s.current).toBe(1)
    expect(s.phase).toBe('playing')
    expect(s.draft).toBe('')
  })

  it('ignores submit after the round finished', () => {
    let s = start()
    for (let i = 0; i < 6; i++) s = submit(s, 'nonsense', 1000 + i)
    expect(s.phase).toBe('finished')
    expect(submit(s, 'Alaska', 9000)).toBe(s)
    expect(roundReducer(s, { type: 'SKIP', now: 9000 })).toBe(s)
  })

  it('the rest after an answer is capped: once it runs out the clock ends the round (ADR-0010 §3a)', () => {
    let s = start()
    s = roundReducer(s, { type: 'SUBMIT', text: 'Alaska', now: 10_000 })
    s = roundReducer(s, { type: 'SET_DRAFT', text: 'jupiter' })
    // Never continued: the rest counts REST_MAX_MS, so the deadline is 135 s, not 120 s.
    expect(roundReducer(s, { type: 'EXPIRE', now: 134_999 }).phase).toBe('playing')
    s = roundReducer(s, { type: 'EXPIRE', now: 135_000 })
    expect(s.endReason).toBe('expired')
    expect(toFinalRecords(s).map((r) => r.result.kind)).toEqual([
      'ranked',
      'ranked',
      'unanswered',
      'unanswered',
      'unanswered',
      'unanswered',
    ])
    expect(roundScore(s)).toBe(3)
    expect(s.finishedAt).toBe(135_000)
    expect(s.pausedMs).toBe(15_000)
  })

  it('expires exactly at the deadline, not before', () => {
    const s = start()
    expect(roundReducer(s, { type: 'EXPIRE', now: 119_999 })).toBe(s)
    expect(roundReducer(s, { type: 'EXPIRE', now: 120_000 }).phase).toBe('finished')
  })

  it('a skipped question scores nothing and the round moves on', () => {
    const s = roundReducer(start(), { type: 'SKIP', now: 500 })
    expect(s.slots[0]?.status).toBe('skipped')
    expect(s.slots[0]?.skips).toBe(1)
    expect(s.current).toBe(1)
    expect(toFinalRecords(s)[0]).toMatchObject({ points: 0, result: { kind: 'skipped' } })
  })

  it('START is idempotent and SET_DRAFT is ignored outside play', () => {
    const s = start()
    expect(roundReducer(s, { type: 'START', now: 5000 })).toBe(s)
    const intro = createRound(config())
    expect(roundReducer(intro, { type: 'SET_DRAFT', text: 'x' })).toBe(intro)
    expect(roundReducer(intro, { type: 'SUBMIT', text: 'x', now: 1 })).toBe(intro)
  })

  it('relaxed rounds never expire and still score', () => {
    let s = start(config({ mode: 'unlimited', timing: 'relaxed' }))
    s = submit(s, 'Alaska', 10 * 3_600_000)
    expect(s.phase).toBe('playing')
    expect(roundScore(s)).toBe(1)
  })

  it.each([
    [{ kind: 'extra', rank: 11 }, 0],
    [{ kind: 'none' }, 0],
    [{ kind: 'ambiguous', candidates: [] }, 0],
    [{ kind: 'skipped' }, 0],
    [{ kind: 'unanswered' }, 0],
  ] as const)('%j scores %s', (result, pts) => {
    expect(pointsForResult(result as never)).toBe(pts)
  })
})

describe('stats and streaks', () => {
  const r = (over: Partial<RoundResult>): RoundResult => ({
    roundId: 'daily-easy',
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
  const days = (...keys: string[]) => keys.map((dateKey) => r({ dateKey }))

  it('one round on a day is enough to count it', () => {
    expect(computeDailyStats(days('2026-12-05'), '2026-12-05').currentStreak).toBe(1)
  })

  it('increments across consecutive days, including month and year ends', () => {
    const h = days('2026-12-30', '2026-12-31', '2027-01-01')
    expect(computeDailyStats(h, '2027-01-01').currentStreak).toBe(3)
  })

  it('stays alive on the day after the last play and resets after a missed day', () => {
    const h = days('2026-12-05', '2026-12-06')
    expect(computeDailyStats(h, '2026-12-07').currentStreak).toBe(2)
    expect(computeDailyStats(h, '2026-12-08').currentStreak).toBe(0)
    expect(computeDailyStats(h, '2026-12-08').longestStreak).toBe(2)
  })

  it('longest streak survives a gap and a later shorter run', () => {
    const h = days('2026-12-01', '2026-12-02', '2026-12-03', '2026-12-06', '2026-12-07')
    const s = computeDailyStats(h, '2026-12-07')
    expect(s).toMatchObject({ currentStreak: 2, longestStreak: 3, daysPlayed: 5 })
  })

  it('does not count Unlimited rounds or malformed dates', () => {
    const h = [
      r({ mode: 'unlimited', dateKey: '2026-12-05' }),
      r({ dateKey: 'garbage' }),
      r({ dateKey: '2026-02-30' }),
      r({ dateKey: undefined }),
    ]
    expect(computeDailyStats(h, '2026-12-05')).toMatchObject({ currentStreak: 0, daysPlayed: 0 })
  })

  it('computes streaks from played day keys, not capped history', () => {
    const keys = ['2026-12-05', '2026-12-06', '2026-12-07']
    expect(computeDailyStats(keys, '2026-12-07')).toMatchObject({ currentStreak: 3, daysPlayed: 3 })
    const s = computeStats([], '2026-12-07', undefined, keys)
    expect(s.daily).toMatchObject({ currentStreak: 3, longestStreak: 3, playedToday: true })
  })

  it('is independent of history order and duplicates', () => {
    const h = days('2026-12-03', '2026-12-01', '2026-12-02', '2026-12-02')
    expect(computeDailyStats(h, '2026-12-03').currentStreak).toBe(3)
  })

  it('London midnight rollover moves the Daily key', () => {
    const before = Date.UTC(2026, 11, 8, 23, 59, 59, 999)
    expect(dailyKeyFromInstant(before)).toBe('2026-12-08')
    expect(dailyKeyFromInstant(before + 1)).toBe('2026-12-09')
    expect(addDays('2026-12-08', 1)).toBe('2026-12-09')
  })

  it('averages exclude relaxed rounds and best score is the best timed round', () => {
    const s = computeStats(
      [r({ score: 20 }), r({ score: 50, timing: 'relaxed' }), r({ score: 40, mode: 'unlimited' })],
      '2026-12-01',
    )
    expect(s.averageScore).toBe(30)
    expect(s.bestScore).toBe(40)
    expect(s.rounds).toBe(3)
  })
})

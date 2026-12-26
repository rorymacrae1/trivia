import { describe, expect, it } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import {
  DAILY_TOTAL_MS,
  canGoto,
  canSkip,
  createRound,
  durationFor,
  nextPending,
  resumeRound,
  roundReducer,
  toFinalRecords,
  toRoundResult,
  toSnapshot,
  type Question,
  type QuestionSlot,
  type QuestionStatus,
  type RoundConfig,
  type RoundState,
} from '@t10/domain'
import { LocalProgressRepository } from '../data/repositories/local'
import { activeRoundV1toV2, dailyV1toV2, historyV1toV2 } from '../storage/migrations'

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
  roundId: 'unl-medium',
  mode: 'unlimited',
  difficulty: 'medium',
  timing: 'timed',
  questions: six,
  ...over,
})
const start = (c = config()) => roundReducer(createRound(c), { type: 'START', now: 0 })
// Ends the rest after the answer at once (0 ms credited); the rest has its own suite (round-rest.test.ts).
const submit = (s: RoundState, text: string, now = 1000) =>
  roundReducer(roundReducer(s, { type: 'SUBMIT', text, now }), { type: 'CONTINUE', now })
const skip = (s: RoundState, now = 1000) => roundReducer(s, { type: 'SKIP', now })
const statuses = (s: RoundState) => s.slots.map((x) => x.status[0]).join('')

describe('durations', () => {
  it.each([
    ['easy', 180_000],
    ['medium', 180_000],
    ['hard', 180_000],
    ['mixed', 180_000],
  ] as const)('%s lasts %s ms', (difficulty, ms) => {
    expect(durationFor(difficulty)).toBe(ms)
    expect(start(config({ difficulty })).endsAt).toBe(ms)
  })

  it('daily total is easy + medium + hard', () => {
    expect(DAILY_TOTAL_MS).toBe(durationFor('easy') + durationFor('medium') + durationFor('hard'))
  })

  it('relaxed rounds have no deadline and store a null duration', () => {
    const s = start(config({ timing: 'relaxed' }))
    expect(s.endsAt).toBeNull()
    expect(toSnapshot(s)?.durationMs).toBeNull()
  })
})

describe('nextPending', () => {
  const slots = (pattern: string): QuestionSlot[] =>
    [...pattern].map((c) => ({
      status: ({ a: 'answered', s: 'skipped', u: 'unanswered' } as const)[
        c as 'a' | 's' | 'u'
      ] as QuestionStatus,
      skips: 0,
      lastSkipAtMs: null,
      record: null,
    }))
  it.each([
    ['assu', 0, 3],
    ['aasasu', 1, 5],
    ['asaaas', 1, 5],
    ['asaaas', 5, 1],
    ['aaaaaa', 5, null],
    ['assaaa', 1, 2],
    ['asssaa', 3, 1],
  ])('%s from %s -> %s', (pattern, from, expected) => {
    expect(nextPending(slots(pattern), from)).toBe(expected)
  })
})

describe('skip and return', () => {
  it('cycles back to skipped questions once the frontier is exhausted', () => {
    let s = start()
    s = skip(s) // Q1 skipped -> Q2
    s = submit(s, 'Jupiter')
    for (let i = 0; i < 3; i++) s = submit(s, 'x')
    expect(statuses(s)).toBe('saaaau')
    s = skip(s) // Q6 skipped; wraps to Q1
    expect(s.current).toBe(0)
    expect(s.slots[0]?.skips).toBe(1)
  })

  it('skip on the only pending question is a no-op', () => {
    let s = start()
    for (let i = 0; i < 5; i++) s = submit(s, 'x')
    expect(canSkip(s)).toBe(false)
    expect(skip(s)).toBe(s)
  })

  it('a revisited answer keeps its skip count and the round ends when nothing is pending', () => {
    let s = start()
    s = skip(s)
    for (let i = 0; i < 5; i++) s = submit(s, 'x')
    expect(s.current).toBe(0)
    s = submit(s, 'Alaska')
    expect(s.phase).toBe('finished')
    expect(s.endReason).toBe('completed')
    expect(toFinalRecords(s)[0]).toMatchObject({ skips: 1, points: 1 })
  })

  it('manual GOTO only reaches skipped questions and marks the left one skipped', () => {
    let s = start()
    s = skip(s) // Q1 skipped, on Q2
    s = submit(s, 'x') // Q3
    expect(canGoto(s, 0)).toBe(true)
    expect(canGoto(s, 1)).toBe(false) // answered
    expect(canGoto(s, 3)).toBe(false) // unanswered
    expect(canGoto(s, s.current)).toBe(false)
    expect(roundReducer(s, { type: 'GOTO', index: 1, now: 2000 })).toBe(s)
    s = roundReducer(s, { type: 'SET_DRAFT', text: 'abc' })
    s = roundReducer(s, { type: 'GOTO', index: 0, now: 2000 })
    expect(statuses(s)).toBe('sasuuu')
    expect(s.current).toBe(0)
    expect(s.draft).toBe('')
    // Frontier first after answering the revisit.
    s = submit(s, 'Alaska')
    expect(s.current).toBe(3)
  })

  it('answered slots never change', () => {
    let s = start()
    s = submit(s, 'Alaska')
    const answered = s.slots[0]
    s = skip(s)
    s = roundReducer(s, { type: 'GOTO', index: 0, now: 1 })
    expect(s.slots[0]).toBe(answered)
  })

  it('expiry auto-submits the draft of a revisited question', () => {
    let s = start()
    s = skip(s)
    for (let i = 0; i < 5; i++) s = submit(s, 'x')
    s = roundReducer(s, { type: 'SET_DRAFT', text: 'alaska' })
    s = roundReducer(s, { type: 'EXPIRE', now: durationFor('medium') })
    expect(s.endReason).toBe('expired')
    expect(toFinalRecords(s)[0]).toMatchObject({ points: 1, skips: 1 })
  })
})

describe('FINISH', () => {
  it('ends the round with unanswered questions left as unanswered', () => {
    const s = roundReducer(start(), { type: 'FINISH', now: 1000 })
    expect(s.endReason).toBe('ended')
    expect(toFinalRecords(s)[0]?.result.kind).toBe('unanswered')
  })

  it('ends a relaxed round with skips outstanding', () => {
    let s = start(config({ timing: 'relaxed' }))
    s = skip(s)
    for (let i = 0; i < 5; i++) s = submit(s, 'x')
    s = roundReducer(s, { type: 'FINISH', now: 5000 })
    expect(s.endReason).toBe('ended')
    expect(toFinalRecords(s)[0]?.result.kind).toBe('skipped')
    expect(toRoundResult(s)).toMatchObject({ durationMs: null, endReason: 'ended' })
  })
})

describe('resume', () => {
  it('restores current, slots and draft', () => {
    let s = start()
    s = skip(s)
    s = roundReducer(s, { type: 'SET_DRAFT', text: 'he' })
    const out = resumeRound(toSnapshot(s) as NonNullable<ReturnType<typeof toSnapshot>>, six, 5000)
    expect(out.kind).toBe('resumed')
    if (out.kind === 'resumed') expect(out.state).toMatchObject({ current: 1, draft: 'he' })
  })

  it('rejects broken invariants', () => {
    const snap = toSnapshot(skip(start())) as NonNullable<ReturnType<typeof toSnapshot>>
    const bad = {
      ...snap,
      slots: snap.slots.map((x, i) => (i === 3 ? { ...x, status: 'skipped' as const } : x)),
    }
    expect(resumeRound(bad, six, 5000).kind).toBe('invalid')
  })
})

describe('storage migrations v1 -> v2', () => {
  const v1rec = (kind: string, atMs: number) => ({
    questionId: 'q',
    input: kind === 'skipped' ? '' : 'a',
    result: { kind },
    points: 0,
    atMs,
  })

  it('migrates an in-flight round, keeping the 60 s clock', () => {
    const out = activeRoundV1toV2({
      roundId: 'daily-easy',
      questionIds: ['a', 'b', 'c'],
      startedAt: 1000,
      endsAt: 61_000,
      records: [v1rec('skipped', 4000), v1rec('none', 8000)],
      draft: 'x',
    }) as { slots: { status: string; skips: number }[]; current: number; durationMs: number }
    expect(out.durationMs).toBe(60_000)
    expect(out.slots.map((s) => [s.status, s.skips])).toEqual([
      ['skipped', 1],
      ['answered', 0],
      ['unanswered', 0],
    ])
    expect(out.current).toBe(2)
    expect(out).not.toHaveProperty('records')
  })

  it('points at the first skipped question when nothing is unanswered', () => {
    const out = activeRoundV1toV2({
      questionIds: ['a', 'b'],
      startedAt: 0,
      endsAt: null,
      records: [v1rec('none', 1), v1rec('skipped', 2)],
    }) as { current: number; durationMs: number | null }
    expect(out.current).toBe(1)
    expect(out.durationMs).toBeNull()
  })

  it('adds duration and skips to history and daily results', () => {
    const result = { timing: 'timed', records: [v1rec('skipped', 1), v1rec('ranked', 2)] }
    const [h] = historyV1toV2([result]) as { durationMs: number; records: { skips: number }[] }[]
    expect(h?.durationMs).toBe(60_000)
    expect(h?.records.map((r) => r.skips)).toEqual([1, 0])
    const d = dailyV1toV2({ '2026-12-01': { easy: { timing: 'relaxed', records: [] } } }) as Record<
      string,
      { easy: { durationMs: null } }
    >
    expect(d['2026-12-01']?.easy.durationMs).toBeNull()
  })

  it('loads stored v1 data through the repository without a backup', async () => {
    window.localStorage.clear()
    const result = {
      roundId: 'daily-easy',
      mode: 'daily',
      dateKey: '2026-12-01',
      difficulty: 'easy',
      timing: 'timed',
      questionIds: ['a'],
      startedAt: 0,
      finishedAt: 5,
      endReason: 'completed',
      score: 0,
      maxScore: 10,
      records: [{ ...v1rec('skipped', 1), questionId: 'a' }],
    }
    window.localStorage.setItem('t10:v1:history', JSON.stringify({ v: 1, data: [result] }))
    const repo = new LocalProgressRepository()
    expect(await repo.getHistory()).toMatchObject([{ durationMs: 60_000, records: [{ skips: 1 }] }])
    expect(Object.keys(window.localStorage).some((k) => k.startsWith('t10:corrupt:'))).toBe(false)
  })
})

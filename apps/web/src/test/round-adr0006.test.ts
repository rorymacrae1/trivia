import { beforeEach, describe, expect, it, vi } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import { LocalProgressRepository } from '../data/repositories/local'
import {
  compareResults,
  computeStats,
  createRound,
  resumeRound,
  retryOffered,
  roundReducer,
  roundScore,
  timeUsedMs,
  toFinalRecords,
  toRoundResult,
  toSnapshot,
  type Question,
  type RoundAction,
  type RoundConfig,
  type RoundResult,
  type RoundSnapshot,
  type RoundState,
  durationFor,
} from '@t10/domain'

/** Start() plays Medium; the deadline is its clock, not a number of this file's own. */
const MEDIUM_MS = durationFor('medium')
const HARD_MS = durationFor('hard')

const byId = (id: string) => seedQuestions.find((x) => x.id === id) as Question
const six = [
  'geo-us-states-by-total-area',
  'sci-largest-solar-system-bodies-by-diameter',
  'hist-longest-lived-us-presidents',
  'film-highest-grossing-films-worldwide',
  'geo-highest-mountains-by-elevation',
  'sport-nba-career-points-leaders',
].map(byId)
// Position of the first answer in each question above.
const ONE = ['Alaska', 'Sun', 'Jimmy Carter', 'Avatar', 'Everest', 'LeBron James']

const config = (over: Partial<RoundConfig> = {}): RoundConfig => ({
  roundId: 'unl-medium',
  mode: 'unlimited',
  difficulty: 'medium',
  timing: 'timed',
  questions: six,
  ...over,
})
const start = (c = config(), now = 0) => roundReducer(createRound(c), { type: 'START', now })
const act = (s: RoundState, a: RoundAction) => roundReducer(s, a)
// Ends the rest after the answer at once (0 ms credited); the rest has its own suite (round-rest.test.ts).
const submit = (s: RoundState, text: string, now = 1000) =>
  act(act(s, { type: 'SUBMIT', text, now }), { type: 'CONTINUE', now })
const skip = (s: RoundState, now = 1000) => act(s, { type: 'SKIP', now })
const draft = (s: RoundState, text: string) => act(s, { type: 'SET_DRAFT', text })
const code = (s: RoundState) => s.slots.map((x) => x.status[0]).join('')
const snapshot = (s: RoundState) => toSnapshot(s) as RoundSnapshot

describe('GOTO guards', () => {
  it('answered, unanswered and current targets return the same state', () => {
    let s = start()
    s = submit(s, 'Alaska') // Q1 answered
    s = skip(s) // Q2 skipped, on Q3
    expect(code(s)).toBe('asuuuu')
    expect(s.current).toBe(2)
    for (const index of [0, 2, 4]) {
      expect(act(s, { type: 'GOTO', index, now: 2000 })).toBe(s)
    }
  })

  it('leaving the current question counts one more skip and clears the draft', () => {
    let s = start()
    s = skip(s)
    s = draft(s, 'half typed')
    s = act(s, { type: 'GOTO', index: 0, now: 2000 })
    expect(s.current).toBe(0)
    expect(s.draft).toBe('')
    expect(s.slots.map((x) => x.skips)).toEqual([1, 1, 0, 0, 0, 0])
    expect(s.slots[1]?.lastSkipAtMs).toBe(2000)
  })
})

describe('completion and final records', () => {
  it('stays open while any skipped question remains', () => {
    let s = start()
    s = skip(s)
    for (const text of ONE.slice(1)) s = submit(s, text)
    expect(s.phase).toBe('playing')
    expect(code(s)).toBe('saaaaa')
    expect(s.current).toBe(0)
  })

  it('timed: records are in question order with kinds and atMs per slot', () => {
    let s = start(config(), 5000)
    s = submit(s, 'Alaska', 6000)
    s = skip(s, 8000)
    s = act(s, { type: 'FINISH', now: 9000 })
    const recs = toFinalRecords(s)
    expect(recs.map((r) => r.questionId)).toEqual(six.map((q) => q.id))
    expect(recs.map((r) => r.result.kind)).toEqual([
      expect.not.stringMatching(/skipped|unanswered/),
      'skipped',
      'unanswered',
      'unanswered',
      'unanswered',
      'unanswered',
    ])
    expect(recs[0]).toMatchObject({ points: 1, atMs: 1000, skips: 0 })
    expect(recs[1]).toMatchObject({ points: 0, atMs: 3000, skips: 1 })
    expect(recs.slice(2).map((r) => r.atMs)).toEqual([MEDIUM_MS, MEDIUM_MS, MEDIUM_MS, MEDIUM_MS])
  })

  it('relaxed: unanswered atMs is the time played', () => {
    let s = start(config({ timing: 'relaxed' }), 5000)
    s = act(s, { type: 'FINISH', now: 12_000 })
    expect(toFinalRecords(s).map((r) => r.atMs)).toEqual(Array(6).fill(7000))
  })
})

describe('EXPIRE with a draft', () => {
  const EXPIRY = MEDIUM_MS

  it('scores the draft on the frontier and leaves the rest unanswered', () => {
    let s = start()
    s = submit(s, 'Alaska')
    s = draft(s, 'jupiter')
    s = act(s, { type: 'EXPIRE', now: EXPIRY })
    expect(s.endReason).toBe('expired')
    expect(s.finishedAt).toBe(EXPIRY)
    expect(toFinalRecords(s).map((r) => r.points)).toEqual([1, 2, 0, 0, 0, 0])
    expect(
      toFinalRecords(s)
        .map((r) => r.result.kind)
        .slice(2),
    ).toEqual(Array(4).fill('unanswered'))
  })

  it('keeps skipped and unanswered statuses when the draft is empty or blank', () => {
    for (const text of ['', '   ']) {
      let s = start()
      s = skip(s)
      s = submit(s, 'Sun')
      s = draft(s, text)
      s = act(s, { type: 'EXPIRE', now: EXPIRY })
      expect(toFinalRecords(s).map((r) => r.result.kind)).toEqual([
        'skipped',
        expect.not.stringMatching(/skipped|unanswered/),
        'unanswered',
        'unanswered',
        'unanswered',
        'unanswered',
      ])
      expect(roundScore(s)).toBe(1)
    }
  })

  it('an explicit draft overrides the stored one', () => {
    let s = start()
    s = draft(s, 'wrong')
    s = act(s, { type: 'EXPIRE', now: EXPIRY, draft: 'Alaska' })
    expect(roundScore(s)).toBe(1)
  })
})

describe('actions after the deadline behave as EXPIRE', () => {
  const late = MEDIUM_MS

  it('SUBMIT scores the submitted text and finishes as expired', () => {
    const s = submit(start(), 'Alaska', late)
    expect(s.endReason).toBe('expired')
    expect(s.finishedAt).toBe(late)
    expect(roundScore(s)).toBe(1)
  })

  it('SKIP scores the draft rather than skipping', () => {
    let s = start()
    s = skip(s)
    s = draft(s, 'Sun')
    s = skip(s, late + 5000)
    expect(s.endReason).toBe('expired')
    expect(s.finishedAt).toBe(late)
    expect(code(s)).toBe('sauuuu')
    expect(roundScore(s)).toBe(1)
  })

  it('GOTO scores the draft of the question being left', () => {
    let s = start()
    s = skip(s)
    s = draft(s, 'Sun')
    s = act(s, { type: 'GOTO', index: 0, now: late })
    expect(s.endReason).toBe('expired')
    expect(code(s)).toBe('sauuuu')
    expect(roundScore(s)).toBe(1)
  })

  it('does nothing one millisecond before the deadline', () => {
    const s = start()
    expect(act(s, { type: 'EXPIRE', now: late - 1 })).toBe(s)
    expect(submit(s, 'Alaska', late - 1).phase).toBe('playing')
  })
})

describe('FINISH guards', () => {
  it('is ignored before the round starts and after it finished', () => {
    const intro = createRound(config())
    expect(act(intro, { type: 'FINISH', now: 1 })).toBe(intro)
    const done = act(start(), { type: 'FINISH', now: 1 })
    expect(act(done, { type: 'FINISH', now: 2 })).toBe(done)
  })
})

describe('invariants under random play', () => {
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  const invariants = (s: RoundState) => {
    expect(s.slots).toHaveLength(six.length)
    s.slots.forEach((slot) => expect(slot.record !== null).toBe(slot.status === 'answered'))
    expect(code(s)).toMatch(/^[as]*u*$/)
    // Only a held miss (ADR-0020) leaves an answered question current.
    if (s.phase === 'playing' && s.slots[s.current]?.status === 'answered') {
      expect(retryOffered(s)).toBe(true)
      expect(s.help).toBeNull()
      expect(s.slots[s.current]?.record?.points).toBe(0)
    }
    expect(roundScore(s)).toBe(s.slots.reduce((sum, x) => sum + (x.record?.points ?? 0), 0))
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'seed %s keeps invariants 1-4 and answered slots frozen, but for the second guess',
    (seed) => {
      const next = rng(seed)
      const pick = <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)] as T
      for (let run = 0; run < 40; run++) {
        const relaxed = next() < 0.3
        let s = start(config({ timing: relaxed ? 'relaxed' : 'timed' }))
        let now = 0
        for (let step = 0; step < 40 && s.phase === 'playing'; step++) {
          now += Math.floor(next() * 4000)
          const roll = next()
          const action: RoundAction =
            roll < 0.3
              ? { type: 'SUBMIT', text: pick([...ONE, 'nonsense', '', '  ']), now }
              : roll < 0.5
                ? { type: 'SKIP', now }
                : roll < 0.75
                  ? { type: 'GOTO', index: Math.floor(next() * 6), now }
                  : roll < 0.9
                    ? { type: 'SET_DRAFT', text: pick(ONE) }
                    : roll < 0.92
                      ? { type: 'FINISH', now }
                      : roll < 0.94
                        ? { type: 'EXPIRE', now }
                        : roll < 0.98
                          ? { type: 'CONTINUE', now }
                          : { type: 'RETRY', now }
          const before = s
          s = act(s, action)
          invariants(s)
          before.slots.forEach((slot, i) => {
            const reopened = action.type === 'RETRY' && i === before.current
            if (slot.status === 'answered' && !reopened) expect(s.slots[i]).toBe(slot)
          })
        }
        if (s.phase === 'finished') {
          const result = toRoundResult(s) as RoundResult
          expect(result.records).toHaveLength(6)
          expect(result.score).toBe(roundScore(s))
        }
      }
    },
  )
})

describe('resumeRound outcomes', () => {
  const midRound = (over: Partial<RoundConfig> = {}) => {
    let s = start(config(over))
    s = submit(s, 'Alaska')
    return draft(s, 'jupiter')
  }

  it('past the deadline a Daily round is finalised with the saved draft scored', () => {
    const snap = snapshot(
      midRound({ mode: 'daily', dateKey: '2026-12-08', roundId: 'daily-medium' }),
    )
    const out = resumeRound(snap, six, MEDIUM_MS + 1)
    expect(out.kind).toBe('finalised')
    if (out.kind !== 'finalised') return
    expect(out.state.endReason).toBe('expired')
    expect(out.state.finishedAt).toBe(MEDIUM_MS)
    expect(roundScore(out.state)).toBe(3)
  })

  it('past the deadline an Unlimited round is discarded', () => {
    expect(resumeRound(snapshot(midRound()), six, MEDIUM_MS).kind).toBe('discarded')
  })

  it('one millisecond before the deadline it resumes with the draft', () => {
    const out = resumeRound(snapshot(midRound()), six, MEDIUM_MS - 1)
    expect(out.kind).toBe('resumed')
    if (out.kind === 'resumed') expect(out.state).toMatchObject({ current: 1, draft: 'jupiter' })
  })

  it('relaxed rounds always resume', () => {
    const out = resumeRound(snapshot(midRound({ timing: 'relaxed' })), six, 10 ** 9)
    expect(out.kind).toBe('resumed')
  })

  it('a snapshot with nothing pending is finalised as completed', () => {
    const snap = snapshot(midRound())
    const answered = snap.slots.map((x, i) =>
      x.record
        ? x
        : {
            ...x,
            status: 'answered' as const,
            record: {
              questionId: six[i]?.id ?? '',
              input: 'x',
              result: { kind: 'unranked' } as never,
              points: 0,
              atMs: 5000,
              skips: 0,
            },
          },
    )
    const out = resumeRound({ ...snap, slots: answered }, six, 1000)
    expect(out.kind).toBe('finalised')
    if (out.kind === 'finalised') expect(out.state.endReason).toBe('completed')
  })

  it.each([
    ['current points at an answered slot', (s: RoundSnapshot) => ({ ...s, current: 0 })],
    ['current is out of range', (s: RoundSnapshot) => ({ ...s, current: 9 })],
    ['current is negative', (s: RoundSnapshot) => ({ ...s, current: -1 })],
    [
      'slot count differs from the questions',
      (s: RoundSnapshot) => ({ ...s, slots: s.slots.slice(1) }),
    ],
    [
      'an answered slot has no record',
      (s: RoundSnapshot) => ({
        ...s,
        slots: s.slots.map((x, i) => (i === 0 ? { ...x, record: null } : x)),
      }),
    ],
    [
      'a record sits on an unanswered slot',
      (s: RoundSnapshot) => ({
        ...s,
        slots: s.slots.map((x, i) => (i === 3 ? { ...x, record: s.slots[0]?.record ?? null } : x)),
      }),
    ],
    [
      'the record belongs to another question',
      (s: RoundSnapshot) => ({
        ...s,
        slots: s.slots.map((x, i) =>
          i === 0 && x.record ? { ...x, record: { ...x.record, questionId: 'other' } } : x,
        ),
      }),
    ],
    [
      'question ids differ',
      (s: RoundSnapshot) => ({ ...s, questionIds: [...s.questionIds].reverse() }),
    ],
  ])('invalid when %s', (_name, mutate) => {
    expect(resumeRound(mutate(snapshot(midRound())), six, 5000).kind).toBe('invalid')
  })
})

describe('stats with difficulty clocks', () => {
  const play = (
    difficulty: 'easy' | 'medium' | 'hard',
    finish: { how: 'complete' | 'expire' | 'end'; at: number },
    over: Partial<RoundConfig> = {},
  ): RoundResult => {
    let s = start(config({ roundId: `unl-${difficulty}`, difficulty, ...over }))
    if (finish.how === 'complete') {
      for (const text of ONE) s = submit(s, text, finish.at)
    } else if (finish.how === 'end') {
      s = act(s, { type: 'FINISH', now: finish.at })
    } else {
      s = act(s, { type: 'EXPIRE', now: finish.at })
    }
    return toRoundResult(s) as RoundResult
  }

  it('time used and left are averaged per difficulty from timed rounds only', () => {
    const history = [
      play('easy', { how: 'complete', at: 30_000 }), // used 30 s of 180 s
      play('easy', { how: 'expire', at: 180_000 }), // used all 180 s
      play('hard', { how: 'end', at: 20_000 }), // used 20 s of 180 s
      play('medium', { how: 'complete', at: 10_000 }, { timing: 'relaxed' }),
    ]
    const stats = computeStats(history, '2026-12-08')
    expect(stats.byDifficulty.easy).toMatchObject({
      rounds: 2,
      averageTimeUsedMs: 105_000,
      averageTimeLeftMs: 75_000,
    })
    expect(stats.byDifficulty.hard).toMatchObject({
      rounds: 1,
      averageTimeUsedMs: 20_000,
      averageTimeLeftMs: 160_000,
    })
    expect(stats.byDifficulty.medium).toMatchObject({
      rounds: 0,
      averageTimeUsedMs: 0,
      averageTimeLeftMs: 0,
    })
    expect(stats.relaxedRounds).toBe(1)
    expect(timeUsedMs(history[3] as RoundResult)).toBeNull()
  })

  it('time used never exceeds the stored duration', () => {
    const r = { ...play('hard', { how: 'expire', at: HARD_MS }), finishedAt: 999_999 }
    expect(timeUsedMs(r)).toBe(HARD_MS)
  })

  it('ranks by score, then time left, then fewer skips', () => {
    const base = play('easy', { how: 'complete', at: 30_000 })
    const withSkips = (r: RoundResult, n: number): RoundResult => ({
      ...r,
      records: r.records.map((x, i) => ({ ...x, skips: i === 0 ? n : 0 })),
    })
    const best = { ...base, score: 30 }
    const quicker = { ...base, score: 20, finishedAt: 10_000 }
    const slower = { ...base, score: 20, finishedAt: 40_000 }
    const fewSkips = withSkips(slower, 0)
    const manySkips = withSkips(slower, 3)
    const ranked = [manySkips, slower, quicker, best, fewSkips].sort(compareResults)
    expect(ranked[0]).toBe(best)
    expect(ranked[1]).toBe(quicker)
    expect(ranked.slice(2, 4)).toEqual(expect.arrayContaining([slower, fewSkips]))
    expect(ranked[4]).toBe(manySkips)
  })

  it('category stats count skipped questions at finish but not unanswered ones', () => {
    let s = start()
    s = submit(s, 'Alaska')
    s = skip(s)
    s = act(s, { type: 'FINISH', now: 5000 })
    const result = toRoundResult(s) as RoundResult
    expect(result.records.map((r) => r.result.kind)).toContain('unanswered')
    const stats = computeStats(
      [result],
      '2026-12-08',
      (id) => seedQuestions.find((q) => q.id === id)?.categoryId,
    )
    const total = Object.values(stats.byCategory).reduce((n, c) => n + c.questions, 0)
    expect(total).toBe(2)
    const geo = stats.byCategory[byId(six[0]?.id ?? '').categoryId]
    expect(geo).toMatchObject({ scored: 1, points: 1 })
    const sci = stats.byCategory[byId(six[1]?.id ?? '').categoryId]
    expect(sci).toMatchObject({ questions: 1, scored: 0, points: 0, averagePoints: 0 })
  })
})

describe('storage: versions per key', () => {
  const ns = (k: string) => `t10:v1:${k}`
  const backups = () => Object.keys(window.localStorage).filter((k) => k.startsWith('t10:corrupt:'))
  const goodResult = () =>
    toRoundResult(
      act(
        start(
          config({
            roundId: 'daily-easy',
            mode: 'daily',
            dateKey: '2026-12-08',
            difficulty: 'easy',
          }),
        ),
        {
          type: 'FINISH',
          now: 1000,
        },
      ),
    ) as RoundResult

  beforeEach(() => {
    window.localStorage.clear()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('writes the v2 envelope for history, daily and active-round and v1 for the rest', async () => {
    const repo = new LocalProgressRepository()
    await repo.recordResult(goodResult())
    await repo.saveActive(snapshot(start()))
    await repo.addSeen(['a'])
    const version = (k: string) =>
      (JSON.parse(window.localStorage.getItem(ns(k)) as string) as { v: number }).v
    expect(['history', 'daily', 'active-round'].map(version)).toEqual([2, 2, 2])
    expect(version('seen')).toBe(1)
  })

  it('a corrupt v2 key is backed up and reset without touching its neighbours', async () => {
    const repo = new LocalProgressRepository()
    await repo.recordResult(goodResult())
    await repo.addSeen(['a'])
    const raw = JSON.stringify({ v: 2, data: [{ roundId: 5 }] })
    window.localStorage.setItem(ns('history'), raw)
    expect(await repo.getHistory()).toEqual([])
    expect(window.localStorage.getItem(ns('history'))).toBeNull()
    expect(backups().map((k) => window.localStorage.getItem(k))).toEqual([raw])
    expect((await repo.getDaily('2026-12-08')).easy).toBeDefined()
    expect(await repo.loadSeen()).toEqual(['a'])
  })

  it('a v2 snapshot saved by a future version is ignored but kept', async () => {
    const raw = JSON.stringify({ v: 3, data: { anything: true } })
    window.localStorage.setItem(ns('active-round'), raw)
    expect(await new LocalProgressRepository().loadActive()).toBeNull()
    expect(window.localStorage.getItem(ns('active-round'))).toBe(raw)
    expect(backups()).toHaveLength(0)
  })

  it('migrated v1 history leaves the stats unchanged', async () => {
    const v2 = goodResult()
    const v1 = {
      ...v2,
      timing: 'timed',
      durationMs: undefined,
      records: v2.records.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'skips')),
      ),
    }
    window.localStorage.setItem(ns('history'), JSON.stringify({ v: 1, data: [v1] }))
    const repo = new LocalProgressRepository()
    const migrated = await repo.getHistory()
    expect(migrated).toHaveLength(1)
    expect(migrated[0]).toMatchObject({ durationMs: 60_000 })
    const after = computeStats(migrated, '2026-12-08')
    const before = computeStats([{ ...v2, durationMs: 60_000 }], '2026-12-08')
    expect(after.rounds).toBe(before.rounds)
    expect(after.totalScore).toBe(before.totalScore)
    expect(after.byDifficulty.easy.bestScore).toBe(before.byDifficulty.easy.bestScore)
  })
})

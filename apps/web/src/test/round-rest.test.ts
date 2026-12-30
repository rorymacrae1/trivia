import { describe, expect, it } from 'vitest'
import {
  REST_MAX_MS,
  START_WAIT_MAX_MS,
  createRound,
  deadlineAt,
  remainingMs,
  resumeRound,
  roundReducer,
  timeUsedMs,
  toRoundResult,
  toSnapshot,
  waitingToStart,
  type RoundAction,
  type RoundState,
  durationFor,
} from '@t10/domain'
import { seedQuestions } from '../data/seedQuestions'

// ADR-0010 §3a: the reveal after an answer is a rest that stops the clock for at most REST_MAX_MS.

const six = seedQuestions.slice(0, 6)
const q0 = six[0]
const hit = q0?.answers.find((a) => a.rank === 4)?.canonical ?? ''
const DURATION = durationFor('medium')

function start(timing: 'timed' | 'relaxed' = 'timed'): RoundState {
  const s = createRound({
    roundId: 'unl-medium',
    mode: 'unlimited',
    difficulty: 'medium',
    timing,
    questions: six,
  })
  return roundReducer(s, { type: 'START', now: 0 })
}

const run = (s: RoundState, ...actions: RoundAction[]) => actions.reduce(roundReducer, s)
const submit = (text: string, now: number): RoundAction => ({ type: 'SUBMIT', text, now })

describe('rest after an answer (ADR-0010 §3a)', () => {
  it('a scored answer on a running timed round starts a rest', () => {
    const s = run(start(), submit(hit, 5000))
    expect(s).toMatchObject({ pausedAt: 5000, pausedMs: 0, endsAt: DURATION })
  })

  it.each([
    ['SKIP', { type: 'SKIP', now: 5000 }],
    ['an empty SUBMIT', submit('  ', 5000)],
    ['GOTO', { type: 'GOTO', index: 0, now: 5000 }],
  ] as const)('%s never starts a rest', (_name, action) => {
    const s = run(start(), { type: 'SKIP', now: 1000 }, action)
    expect(s.pausedAt).toBeNull()
  })

  it('relaxed rounds and the answer that completes the round never rest', () => {
    expect(run(start('relaxed'), submit(hit, 5000)).pausedAt).toBeNull()
    let s = start()
    for (let i = 0; i < 6; i++)
      s = run(s, submit('nonsense', 1000 * (i + 1)), { type: 'CONTINUE', now: 1000 * (i + 1) })
    expect(s).toMatchObject({ phase: 'finished', pausedAt: null })
  })

  it.each([
    // [rest length before CONTINUE, credited]
    [0, 0],
    [4000, 4000],
    [REST_MAX_MS, REST_MAX_MS],
    [REST_MAX_MS + 1, REST_MAX_MS],
    [10 * 60_000, REST_MAX_MS],
  ])('CONTINUE after %i ms credits %i ms', (rest, credited) => {
    const s = run(start(), submit(hit, 5000), { type: 'CONTINUE', now: 5000 + rest })
    expect(s).toMatchObject({ pausedAt: null, pausedMs: credited, endsAt: DURATION + credited })
  })

  it('the clock is frozen during the rest, then runs again after the cap', () => {
    const s = run(start(), submit(hit, 5000))
    expect([0, 1000, REST_MAX_MS].map((d) => remainingMs(s, 5000 + d))).toEqual([
      DURATION - 5000,
      DURATION - 5000,
      DURATION - 5000,
    ])
    expect(remainingMs(s, 5000 + REST_MAX_MS + 1000)).toBe(DURATION - 6000)
    expect(deadlineAt(s, 5000 + 3000)).toBe(DURATION + 3000)
  })

  it('every timed action ends the rest; CONTINUE without one returns the same state', () => {
    const resting = run(start(), submit(hit, 5000))
    for (const action of [
      { type: 'SKIP', now: 8000 },
      { type: 'FINISH', now: 8000 },
      submit('nonsense', 8000),
    ] as const) {
      expect(roundReducer(resting, action).pausedMs).toBe(3000)
    }
    const plain = start()
    expect(roundReducer(plain, { type: 'CONTINUE', now: 1000 })).toBe(plain)
  })

  it('answer times and time used are play time; rests are not', () => {
    const s = run(
      start(),
      submit(hit, 5000),
      { type: 'CONTINUE', now: 12_000 }, // 7 s rest
      submit('nonsense', 20_000),
      { type: 'FINISH', now: 30_000 }, // ends the second rest: 10 s, capped at REST_MAX_MS
    )
    expect(s.slots.map((x) => x.record?.atMs ?? null).slice(0, 2)).toEqual([5000, 13_000])
    const result = toRoundResult(s)
    expect(result).toMatchObject({ pausedMs: 17_000, finishedAt: 30_000 })
    expect(result && timeUsedMs(result)).toBe(13_000)
  })

  it('a round expires once the rest has run out: endsAt + REST_MAX_MS', () => {
    const s = run(start(), submit(hit, 5000))
    expect(roundReducer(s, { type: 'EXPIRE', now: DURATION + REST_MAX_MS - 1 }).phase).toBe(
      'playing',
    )
    expect(roundReducer(s, { type: 'EXPIRE', now: DURATION + REST_MAX_MS })).toMatchObject({
      phase: 'finished',
      endReason: 'expired',
      finishedAt: DURATION + REST_MAX_MS,
    })
  })

  it('a reload during a rest ends it, crediting at most the cap', () => {
    const snap = toSnapshot(run(start(), submit(hit, 5000)))
    expect(snap).toMatchObject({ pausedAt: 5000, pausedMs: 0 })
    if (!snap) return
    const soon = resumeRound(snap, six, 9000)
    expect(soon.kind === 'resumed' && soon.state).toMatchObject({
      pausedAt: null,
      pausedMs: 4000,
      endsAt: DURATION + 4000,
    })
    const later = resumeRound(snap, six, 60_000)
    expect(later.kind === 'resumed' && later.state).toMatchObject({ pausedMs: REST_MAX_MS })
    expect(resumeRound(snap, six, DURATION + REST_MAX_MS).kind).toBe('discarded')
  })

  it('results stored before the rest existed have no pausedMs and keep their time used', () => {
    const s = run(
      start(),
      submit(hit, 5000),
      { type: 'CONTINUE', now: 5000 },
      { type: 'FINISH', now: 40_000 },
    )
    const result = toRoundResult(s)
    expect(result).not.toHaveProperty('pausedMs')
    expect(result && timeUsedMs(result)).toBe(40_000)
  })
})

describe('waiting for the first question (ADR-0052)', () => {
  /** As the server creates it: the clock is stopped from the first moment. */
  const waiting = () => ({ ...start(), pausedAt: 0 })

  it('is a clock stopped since the start, not a rest after an answer', () => {
    expect(waitingToStart(waiting())).toBe(true)
    expect(waitingToStart(start())).toBe(false)
    expect(waitingToStart(run(start(), submit(hit, 5000)))).toBe(false)
  })

  it.each([
    [400, 400],
    [22_000, 22_000],
    [START_WAIT_MAX_MS, START_WAIT_MAX_MS],
    [60_000, START_WAIT_MAX_MS],
  ])('questions on screen after %i ms: %i ms are not counted', (after, credited) => {
    const s = run(waiting(), { type: 'CONTINUE', now: after })
    expect(s).toMatchObject({
      current: 0,
      pausedAt: null,
      pausedMs: credited,
      endsAt: DURATION + credited,
    })
    expect(remainingMs(s, after)).toBe(DURATION - (after - credited))
  })

  it('an answer that arrives first ends the wait too, and its time is play time', () => {
    const s = run(waiting(), submit(hit, 22_000))
    expect(s).toMatchObject({ pausedAt: 22_000, pausedMs: 22_000, endsAt: DURATION + 22_000 })
    expect(s.slots[0]?.record?.atMs).toBe(0)
  })

  it('an answer in the same millisecond as the start is a rest, not a wait', () => {
    const s = run(start(), submit(hit, 0))
    expect(s.pausedAt).not.toBeNull()
    expect(waitingToStart(s)).toBe(false)
    expect(remainingMs(s, 0)).toBe(DURATION)
    expect(run(s, { type: 'CONTINUE', now: 60_000 }).pausedMs).toBe(REST_MAX_MS)
  })

  it('a round nobody opened expires after the longest wait', () => {
    const at = DURATION + START_WAIT_MAX_MS
    expect(roundReducer(waiting(), { type: 'EXPIRE', now: at - 1 }).phase).toBe('playing')
    expect(roundReducer(waiting(), { type: 'EXPIRE', now: at })).toMatchObject({
      phase: 'finished',
      finishedAt: at,
    })
  })
})

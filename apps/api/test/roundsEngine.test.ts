import { describe, expect, it } from 'vitest'
import type { RoundActionRequest } from '@t10/contracts'
import {
  CHECK_WAIT_MAX_MS,
  REST_MAX_MS,
  START_WAIT_MAX_MS,
  createRound,
  mulberry32,
  remainingMs,
  roundReducer,
  roundScore,
  type Question,
  type RoundState,
} from '@t10/domain'
import { seedQuestions } from '@t10/content'
import { ControllableClock } from '../src/platform/clock'
import {
  decide,
  expireAtDeadline,
  isOverdue,
  replayOf,
  requestHash,
  slotColumns,
  toState,
  type AnswerRow,
  type RoundRow,
} from '../src/modules/rounds/engine'

const T0 = Date.parse('2026-12-09T10:00:00Z')
const GRACE = 2000
const QUESTIONS = seedQuestions.slice(0, 6)
const q0 = QUESTIONS[0] as Question
const rank3 = q0.answers.find((a) => a.rank === 3)?.canonical ?? ''

function started(
  timing: 'timed' | 'relaxed' = 'timed',
  mode: 'daily' | 'unlimited' = 'daily',
  difficulty: RoundState['config']['difficulty'] = 'easy',
): RoundState {
  const config = {
    roundId: '00000000-0000-7000-8000-000000000001',
    mode,
    ...(mode === 'daily' && { dateKey: '2026-12-09' }),
    difficulty,
    timing,
    durationMs: timing === 'timed' ? 120_000 : null,
    questions: QUESTIONS,
  }
  return roundReducer(createRound(config), { type: 'START', now: T0 })
}

const submit = (text: string, position = 0): RoundActionRequest => ({
  type: 'SUBMIT',
  position,
  text,
})

describe('decide: suggestions (ADR-0033)', () => {
  const near = { ...submit('mexico new'), suggest: true } as RoundActionRequest
  const late = T0 + 120_000 + 1000

  it('ends a running rest but leaves the question open', () => {
    const resting = { ...started(), pausedAt: T0 + 5000 }
    const d = decide(resting, near, T0 + 8000, GRACE)
    expect(d).toMatchObject({
      outcome: 'suggested',
      problem: null,
      suggestion: { kind: 'near', text: 'New Mexico' },
      state: { pausedAt: null, endsAt: T0 + 123_000, current: 0 },
    })
    expect(d.state.slots[0]?.record).toBeNull()
  })

  it('on Hard, one that arrives in grace is dropped and the round keeps its points', () => {
    const d = decide(started('timed', 'daily', 'hard'), near, late, GRACE)
    expect(d).toMatchObject({ outcome: 'rejected_late', problem: 'round_expired' })
    expect(d.state).toMatchObject({ phase: 'finished', endReason: 'expired' })
  })

  it('on Hard, a wrong answer in grace still counts as a miss', () => {
    const wrong = { ...submit('atlantis'), suggest: true } as RoundActionRequest
    const d = decide(started('timed', 'daily', 'hard'), wrong, late, GRACE)
    expect(d).toMatchObject({ outcome: 'grace', state: { endReason: 'expired' } })
    expect(d.state.slots[0]?.record?.result.kind).toBe('none')
  })
})

describe('decide: a revealed answer (ADR-0055)', () => {
  const help = { type: 'HELP', position: 0, kind: 'reveal' } as const
  const open = decide(started('timed', 'daily', 'medium'), help, T0 + 1000, GRACE).state
  const shown = open.reveal?.answer?.canonical ?? ''
  const typed = { kind: 'revealed', text: shown }

  it('is never scored, with or without `suggest`, and however often it is typed', () => {
    for (const suggest of [{}, { suggest: true as const }])
      expect(decide(open, { ...submit(shown), ...suggest }, T0 + 2000, GRACE, 99)).toEqual({
        state: open,
        outcome: 'noop',
        problem: null,
        suggestion: typed,
      })
  })

  it('still ends a running rest', () => {
    const resting = { ...open, pausedAt: T0 + 5000 }
    expect(decide(resting, submit(shown), T0 + 8000, GRACE)).toMatchObject({
      outcome: 'applied',
      suggestion: typed,
      state: { pausedAt: null, endsAt: T0 + 123_000, current: 0 },
    })
  })

  it('is left unanswered, not missed, in grace', () => {
    const late = T0 + 120_000 + 1000
    for (const req of [submit(shown), { type: 'EXPIRE', position: 0, draft: shown } as const]) {
      const d = decide(open, req, late, GRACE)
      expect(d.state).toMatchObject({ phase: 'finished', endReason: 'expired' })
      expect(d.state.slots[0]).toMatchObject({ status: 'unanswered', record: null })
    }
  })
})

describe('decide: deadline and grace (ADR-0010 §3, test 3)', () => {
  const clock = new ControllableClock()
  const deadline = T0 + 120_000

  it.each([
    ['deadline − 1 ms', -1, 'applied', 'playing', null],
    ['deadline', 0, 'applied', 'finished', null],
    ['deadline + 1 ms', 1, 'grace', 'finished', null],
    ['deadline + grace', GRACE, 'grace', 'finished', null],
    ['deadline + grace + 1 ms', GRACE + 1, 'rejected_late', 'finished', 'round_expired'],
  ] as const)('SUBMIT at %s', (_name, offset, outcome, phase, problem) => {
    clock.set(deadline + offset)
    const d = decide(started(), submit(rank3), clock.now(), GRACE)
    expect(d.outcome).toBe(outcome)
    expect(d.problem).toBe(problem)
    expect(d.state.phase).toBe(phase)
    const slot = d.state.slots[0]
    if (problem) {
      expect(slot?.status).toBe('unanswered')
      expect(d.state.endReason).toBe('expired')
    } else {
      expect(slot?.record?.points).toBe(3)
      // atMs is clamped to the deadline (ADR-0010 §3).
      expect(slot?.record?.atMs).toBe(Math.min(offset, 0) + 120_000)
    }
    if (phase === 'finished') expect(d.state.finishedAt).toBe(deadline)
  })

  it('only the first of two late SUBMITs within grace scores (test 4)', () => {
    clock.set(deadline + 500)
    const first = decide(started(), submit(rank3), clock.now(), GRACE)
    clock.advance(500)
    const second = decide(first.state, submit('anything', first.state.current), clock.now(), GRACE)
    expect(second).toMatchObject({ outcome: 'rejected_late', problem: 'round_expired' })
    expect(second.state).toBe(first.state)
  })

  it('SKIP, GOTO and FINISH inside grace expire without scoring → round_expired', () => {
    for (const req of [{ type: 'SKIP', position: 0 }, { type: 'FINISH' }] as RoundActionRequest[]) {
      const d = decide(started(), req, deadline + 1, GRACE)
      expect(d).toMatchObject({ outcome: 'rejected_late', problem: 'round_expired' })
      expect(d.state).toMatchObject({ phase: 'finished', endReason: 'expired' })
    }
  })

  it('EXPIRE: early is a no-op; with a draft in grace scores; empty past grace is 200', () => {
    const s = started()
    expect(decide(s, { type: 'EXPIRE', position: 0, draft: rank3 }, deadline - 1, GRACE)).toEqual({
      state: s,
      outcome: 'noop',
      problem: null,
    })
    const inGrace = decide(s, { type: 'EXPIRE', position: 0, draft: rank3 }, deadline + 10, GRACE)
    expect(inGrace).toMatchObject({ outcome: 'grace', problem: null })
    expect(inGrace.state.slots[0]?.record?.points).toBe(3)
    const late = decide(s, { type: 'EXPIRE', position: 0 }, deadline + GRACE + 1, GRACE)
    expect(late).toMatchObject({
      outcome: 'applied',
      problem: null,
      state: { phase: 'finished', endReason: 'expired' },
    })
    // A replayed EXPIRE on the expired round stays 200.
    expect(
      decide(late.state, { type: 'EXPIRE', position: 0 }, deadline + 60_000, GRACE),
    ).toMatchObject({ outcome: 'noop', problem: null })
  })

  it('past grace a stale position is still round_expired, not stale_position', () => {
    expect(decide(started(), submit(rank3, 4), deadline + GRACE + 1, GRACE).problem).toBe(
      'round_expired',
    )
  })

  it('isOverdue only after deadline + grace, never for relaxed', () => {
    expect(isOverdue(started(), deadline + GRACE, GRACE)).toBe(false)
    expect(isOverdue(started(), deadline + GRACE + 1, GRACE)).toBe(true)
    expect(isOverdue(started('relaxed'), deadline * 2, GRACE)).toBe(false)
  })
})

describe('decide: positions, guards and finished rounds', () => {
  it('stale position → 409, nothing changes', () => {
    const s = started()
    expect(decide(s, submit(rank3, 1), T0 + 1000, GRACE)).toEqual({
      state: s,
      outcome: 'stale',
      problem: 'stale_position',
    })
  })

  it('guarded no-ops return the same state (GOTO to an unanswered slot, empty SUBMIT)', () => {
    const s = started()
    expect(decide(s, { type: 'GOTO', position: 0, target: 3 }, T0 + 1, GRACE)).toEqual({
      state: s,
      outcome: 'noop',
      problem: null,
    })
    expect(decide(s, submit('   '), T0 + 1, GRACE)).toEqual({
      state: s,
      outcome: 'noop',
      problem: null,
    })
  })

  it('answered questions stay locked: GOTO back to an answered slot is a no-op', () => {
    const submitted = decide(started(), submit(rank3), T0 + 1000, GRACE).state
    const answered = decide(submitted, { type: 'CONTINUE', position: 1 }, T0 + 1000, GRACE).state
    expect(
      decide(answered, { type: 'GOTO', position: 1, target: 0 }, T0 + 2000, GRACE).outcome,
    ).toBe('noop')
  })

  it('relaxed rounds are untimed and end with FINISH', () => {
    const s = started('relaxed', 'unlimited')
    const late = decide(s, submit(rank3), T0 + 10 * 86_400_000, GRACE)
    expect(late.outcome).toBe('applied')
    const ended = decide(late.state, { type: 'FINISH' }, T0 + 11 * 86_400_000, GRACE)
    expect(ended).toMatchObject({
      outcome: 'applied',
      state: { phase: 'finished', endReason: 'ended' },
    })
    expect(decide(ended.state, submit('x', ended.state.current), T0, GRACE)).toMatchObject({
      problem: 'round_finished',
    })
  })
})

// Rows as the service persists them; toState must give back the reducer's state exactly.
function rowsOf(state: RoundState): { r: RoundRow; answers: AnswerRow[] } {
  const r: RoundRow = {
    id: state.config.roundId,
    playerId: '00000000-0000-7000-8000-0000000000aa',
    mode: state.config.mode,
    dailyDate: state.config.dateKey ?? null,
    difficulty: state.config.difficulty,
    timing: state.config.timing,
    categories: null,
    durationMs:
      state.endsAt === null ? null : state.endsAt - (state.startedAt ?? 0) - state.pausedMs,
    startedAt: new Date(state.startedAt ?? 0),
    endsAt: state.endsAt === null ? null : new Date(state.endsAt),
    pausedAt: state.pausedAt === null ? null : new Date(state.pausedAt),
    pausedMs: state.pausedMs,
    revealPosition: state.reveal?.position ?? null,
    revealRank: state.reveal?.answer?.rank ?? null,
    helpKind: state.help?.kind ?? null,
    helpPosition: state.help?.position ?? null,
    finishedAt: state.finishedAt === null ? null : new Date(state.finishedAt),
    lastActionAt: new Date(state.startedAt ?? 0),
    status: state.phase === 'playing' ? 'playing' : 'finished',
    endReason: state.endReason,
    currentPosition: state.current,
    score: null,
    source: 'live',
    sourceRoundRef: null,
    leaderboardEligible: false,
    startIdempotencyKey: null,
  }
  const answers = state.slots.map((s, position) => ({
    roundId: r.id,
    position,
    ...slotColumns(s, new Date(T0)),
  }))
  return { r, answers }
}

function randomRequest(rand: () => number, s: RoundState): RoundActionRequest {
  const q = s.config.questions[s.current] as Question
  const texts = [
    q.answers[Math.floor(rand() * 10)]?.canonical ?? '',
    q.answers[Math.floor(rand() * 10)]?.aliases[0] ?? 'zz',
    q.extraAnswers[0]?.canonical ?? 'nothing',
    'definitely not an answer',
    '',
  ]
  const position = rand() < 0.1 ? Math.floor(rand() * 6) : s.current
  const pick = rand()
  if (pick < 0.5)
    return { type: 'SUBMIT', position, text: texts[Math.floor(rand() * texts.length)] ?? '' }
  if (pick < 0.6) return { type: rand() < 0.5 ? 'RETRY' : 'CONTINUE', position }
  if (pick < 0.65)
    return {
      type: 'HELP',
      position,
      kind: (['time', 'clue', 'reveal'] as const)[Math.floor(rand() * 3)] ?? 'reveal',
    }
  if (pick < 0.78) return { type: 'SKIP', position }
  if (pick < 0.92) return { type: 'GOTO', position, target: Math.floor(rand() * 6) }
  if (pick < 0.97) return { type: 'EXPIRE', position, draft: texts[0] ?? '' }
  return { type: 'FINISH' }
}

describe('reducer parity (pure, seeded)', () => {
  it('for 1000 sequences: within the deadline decide == reducer, and rows round-trip to the same state', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const rand = mulberry32(seed)
      const levels = ['easy', 'medium', 'hard', 'mixed'] as const
      let state = started(
        rand() < 0.3 ? 'relaxed' : 'timed',
        rand() < 0.5 ? 'daily' : 'unlimited',
        levels[seed % 4],
      )
      let now = T0
      for (let step = 0; step < 20 && state.phase === 'playing'; step++) {
        now += Math.floor(rand() * 15_000)
        const req = randomRequest(rand, state)
        const d = decide(state, req, now, GRACE)
        if (d.problem === null && (state.endsAt === null || now <= state.endsAt)) {
          const action =
            req.type === 'GOTO'
              ? { type: 'GOTO' as const, index: req.target, now }
              : req.type === 'SUBMIT'
                ? { type: 'SUBMIT' as const, text: req.text, now }
                : req.type === 'EXPIRE'
                  ? { type: 'EXPIRE' as const, now, draft: req.draft ?? '' }
                  : req.type === 'HELP'
                    ? { type: 'HELP' as const, kind: req.kind, now }
                    : { type: req.type, now }
          expect(d.state, `seed ${seed} step ${step}`).toEqual(roundReducer(state, action))
        }
        state = d.state
        const { r, answers } = rowsOf(state)
        expect(toState(r, QUESTIONS, answers), `seed ${seed} step ${step}`).toEqual({
          ...state,
          draft: '',
          // The clue's letter is not stored; views read it from the pinned question.
          help: state.help && { kind: state.help.kind, position: state.help.position },
        })
      }
    }
  })
})

describe('decide: Hard in the grace period (ADR-0020)', () => {
  const hard = () => started('timed', 'daily', 'hard')
  const inGrace = T0 + 120_000 + 500

  it('a locked-in answer scores, or resets the score when it misses', () => {
    const hit = decide(hard(), submit(rank3), inGrace, GRACE)
    expect(hit).toMatchObject({ outcome: 'grace', state: { endReason: 'expired' } })
    expect(hit.state.slots[0]?.record?.points).toBe(3)
    const won = decide(hard(), submit(rank3), T0 + 1000, GRACE).state
    const wrong = { type: 'SUBMIT', position: 1, text: 'definitely not an answer' } as const
    // The rest after the first answer moved the deadline on by its full length.
    const miss = decide(won, wrong, inGrace + REST_MAX_MS, GRACE)
    expect(miss).toMatchObject({ outcome: 'grace', problem: null, state: { endReason: 'expired' } })
    expect(miss.state.slots[1]?.record?.lost).toBe(3)
    expect(roundScore(miss.state)).toBe(0)
  })

  it('a half-typed answer is dropped, not scored', () => {
    for (const draft of [rank3, 'definitely not']) {
      const d = decide(hard(), { type: 'EXPIRE', position: 0, draft }, inGrace, GRACE)
      expect(d).toMatchObject({ problem: null, state: { endReason: 'expired' } })
      expect(d.state.slots[0]?.record).toBeNull()
    }
  })
})

describe('idempotency', () => {
  it('the request hash ignores key order and changes with the body', () => {
    const a = requestHash({ type: 'SUBMIT', position: 1, text: 'Brazil' })
    const reordered = JSON.parse(
      '{"text":"Brazil","position":1,"type":"SUBMIT"}',
    ) as RoundActionRequest
    expect(requestHash(reordered).equals(a)).toBe(true)
    expect(requestHash({ type: 'SUBMIT', position: 1, text: 'brazil' }).equals(a)).toBe(false)
    expect(a).toHaveLength(32)
  })

  it('a replay with the same body returns the stored response; another body → null (422)', () => {
    const hash = requestHash({ type: 'SKIP', position: 0 })
    const stored = {
      requestHash: hash,
      response: { status: 409, body: { type: 'stale_position' } },
    }
    expect(replayOf(stored, requestHash({ type: 'SKIP', position: 0 }))).toEqual(stored.response)
    expect(replayOf(stored, requestHash({ type: 'SKIP', position: 1 }))).toBeNull()
  })
})

describe('rest after an answer (ADR-0010 §3a)', () => {
  const deadline = T0 + 120_000
  const rested = () => decide(started(), submit(rank3), T0 + 10_000, GRACE).state

  it('a scored SUBMIT on a timed round starts a rest; the clock is stopped during it', () => {
    const s = rested()
    expect(s).toMatchObject({ pausedAt: T0 + 10_000, pausedMs: 0, endsAt: deadline })
    expect(remainingMs(s, T0 + 10_000)).toBe(110_000)
    expect(remainingMs(s, T0 + 10_000 + REST_MAX_MS)).toBe(110_000)
    expect(remainingMs(s, T0 + 10_000 + REST_MAX_MS + 1000)).toBe(109_000)
  })

  it.each([
    ['CONTINUE after 4 s credits 4 s', 4000, 4000],
    ['CONTINUE at the cap credits the cap', REST_MAX_MS, REST_MAX_MS],
    ['CONTINUE after 60 s credits only the cap', 60_000, REST_MAX_MS],
  ])('%s', (_name, after, credited) => {
    const d = decide(rested(), { type: 'CONTINUE', position: 1 }, T0 + 10_000 + after, GRACE)
    expect(d.outcome).toBe('applied')
    expect(d.state).toMatchObject({
      pausedAt: null,
      pausedMs: credited,
      endsAt: deadline + credited,
    })
  })

  it('any other action ends the rest, and answer times are play time', () => {
    const s = rested()
    const next = decide(s, submit(rank3, 1), T0 + 16_000, GRACE).state
    // 6 s of rest credited; the second answer was given 10 s into play.
    expect(next.slots[1]?.record?.atMs).toBe(10_000)
    expect(next).toMatchObject({ pausedMs: 6000, endsAt: deadline + 6000, pausedAt: T0 + 16_000 })
    const skipped = decide(s, { type: 'SKIP', position: 1 }, T0 + 12_000, GRACE).state
    expect(skipped).toMatchObject({ pausedAt: null, pausedMs: 2000 })
  })

  it('CONTINUE without a rest is a no-op; SKIP, relaxed rounds and a finishing SUBMIT never rest', () => {
    const plain = started()
    expect(decide(plain, { type: 'CONTINUE', position: 0 }, T0 + 1000, GRACE).outcome).toBe('noop')
    expect(decide(plain, { type: 'SKIP', position: 0 }, T0 + 1000, GRACE).state.pausedAt).toBeNull()
    expect(
      decide(started('relaxed', 'unlimited'), submit(rank3), T0 + 1000, GRACE).state.pausedAt,
    ).toBeNull()
  })

  it('a resting round is overdue only after endsAt + REST_MAX_MS + grace, and expires with the full cap', () => {
    const s = rested()
    expect(isOverdue(s, deadline + GRACE + 1, GRACE)).toBe(false)
    expect(isOverdue(s, deadline + REST_MAX_MS + GRACE, GRACE)).toBe(false)
    expect(isOverdue(s, deadline + REST_MAX_MS + GRACE + 1, GRACE)).toBe(true)
    const expired = expireAtDeadline(s)
    expect(expired).toMatchObject({
      phase: 'finished',
      endReason: 'expired',
      finishedAt: deadline + REST_MAX_MS,
      pausedAt: null,
      pausedMs: REST_MAX_MS,
    })
    // Late actions on a resting round: grace counts from the deadline with the full rest.
    const late = decide(s, submit('x', 1), deadline + REST_MAX_MS + 1, GRACE)
    expect(late).toMatchObject({ outcome: 'grace', state: { finishedAt: deadline + REST_MAX_MS } })
  })

  it('round-trips through the row columns', () => {
    const s = rested()
    const { r, answers } = rowsOf(s)
    expect(toState(r, QUESTIONS, answers)).toEqual(s)
  })
})

describe('a title two answers share (ADR-0025)', () => {
  it('keeps how the answer matched when the round is stored', () => {
    const musicals = seedQuestions.find(
      (q) => q.id === 'film-highest-grossing-musical-films-worldwide',
    ) as Question
    const s = started()
    const playing = { ...s, config: { ...s.config, questions: [musicals, ...QUESTIONS.slice(1)] } }
    const { state } = decide(playing, submit('the lion king'), T0 + 1000, GRACE)
    const slot = state.slots[0]
    if (!slot) throw new Error('no slot')
    expect(slotColumns(slot, new Date(T0))).toMatchObject({
      resultKind: 'ranked',
      matchedRank: 1,
      via: 'shared',
      points: 1,
    })
  })
})

describe('waiting for the first question (ADR-0052)', () => {
  const waiting = () => ({ ...started(), pausedAt: T0 })
  const deadline = T0 + 120_000 + START_WAIT_MAX_MS

  it('is overdue only after the longest wait and the grace, and expires at that deadline', () => {
    expect(isOverdue(waiting(), deadline + GRACE, GRACE)).toBe(false)
    expect(isOverdue(waiting(), deadline + GRACE + 1, GRACE)).toBe(true)
    expect(expireAtDeadline(waiting())).toMatchObject({
      endReason: 'expired',
      finishedAt: deadline,
      pausedMs: START_WAIT_MAX_MS,
    })
  })

  it('an answer in the grace period is scored at the moved deadline', () => {
    expect(decide(waiting(), submit(rank3), deadline + 1, GRACE)).toMatchObject({
      outcome: 'grace',
      state: { finishedAt: deadline },
    })
  })
})

describe('decide: waiting for the network is free (ADR-0054)', () => {
  const deadline = T0 + 120_000
  const at = (t: number) => new Date(t).toISOString()
  const sent = (t: number): RoundActionRequest => ({
    type: 'SUBMIT',
    position: 0,
    text: rank3,
    at: at(t),
  })

  it('gives back the time an answer took to arrive', () => {
    const d = decide(started(), sent(T0 + 10_000), T0 + 18_000, GRACE)
    expect(d.state).toMatchObject({ endsAt: deadline + 8_000, pausedAt: T0 + 18_000 })
    expect(d.state.slots[0]?.record?.atMs).toBe(10_000)
  })

  it(`gives back at most ${CHECK_WAIT_MAX_MS} ms of it`, () => {
    const d = decide(started(), sent(T0 + 10_000), T0 + 60_000, GRACE)
    expect(d.state.endsAt).toBe(deadline + CHECK_WAIT_MAX_MS)
  })

  it('scores an answer locked in before the deadline that arrives well after it', () => {
    const d = decide(started(), sent(deadline - 1_000), deadline + 9_000, GRACE)
    expect(d).toMatchObject({ outcome: 'applied', problem: null })
    expect(d.state.slots[0]?.record?.points).toBe(3)
  })

  it('never counts the same time twice, or time before the last action', () => {
    const t = T0 + 30_000
    const d = decide(started(), sent(T0 + 1_000), t, GRACE, 0, t - 2_000)
    expect(d.state.endsAt).toBe(deadline + 2_000)
    // A running rest already covers the wait.
    const resting = { ...started(), pausedAt: T0 + 25_000 }
    expect(decide(resting, sent(T0 + 26_000), t, GRACE).state.endsAt).toBe(deadline + 5_000)
  })

  it('ignores a time in the future', () => {
    expect(decide(started(), sent(T0 + 99_000), T0 + 10_000, GRACE).state.endsAt).toBe(deadline)
  })

  it('starts the rest when the result was shown, not when the server scored it', () => {
    const resting = { ...started(), pausedAt: T0 + 10_000 }
    const next: RoundActionRequest = { type: 'CONTINUE', position: 0, at: at(T0 + 16_000) }
    // Six seconds to arrive, then a ten second read.
    expect(decide(resting, next, T0 + 26_000, GRACE).state.endsAt).toBe(deadline + 16_000)
  })
})

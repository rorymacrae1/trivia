import { describe, expect, it } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import {
  EXTRA_TIME_MS,
  createRound,
  firstLetterOf,
  helpsFor,
  matchAnswer,
  remainingMs,
  resumeRound,
  retryOffered,
  roundReducer,
  roundScore,
  toRoundResult,
  toSnapshot,
  type Question,
  type RoundAction,
  type RoundConfig,
  type RoundSnapshot,
  type RoundState,
  durationFor,
} from '@t10/domain'

// ADR-0020: what makes Easy, Medium and Hard different games.

const states = seedQuestions.find((q) => q.id === 'geo-us-states-by-total-area') as Question
const three = [
  states,
  ...['sci-largest-solar-system-bodies-by-diameter', 'hist-longest-lived-us-presidents'].map(
    (id) => seedQuestions.find((q) => q.id === id) as Question,
  ),
]
const start = (difficulty: RoundConfig['difficulty'], over: Partial<RoundConfig> = {}) =>
  roundReducer(
    createRound({
      roundId: `unl-${difficulty}`,
      mode: 'unlimited',
      difficulty,
      timing: 'timed',
      questions: three,
      ...over,
    }),
    { type: 'START', now: 0 },
  )
const act = (s: RoundState, ...actions: RoundAction[]) => actions.reduce(roundReducer, s)
const submit = (text: string, now = 1000): RoundAction => ({ type: 'SUBMIT', text, now })
const kinds = (s: RoundState) => toRoundResult(s)?.records.map((r) => r.result.kind)

describe('helps per level', () => {
  it.each([
    ['easy', 'timed', ['retry', 'time', 'clue']],
    ['easy', 'relaxed', ['retry', 'clue']],
    ['medium', 'timed', ['retry']],
    ['hard', 'timed', []],
    ['mixed', 'timed', []],
  ] as const)('%s %s: %j', (difficulty, timing, helps) => {
    expect(helpsFor({ difficulty, timing })).toEqual(helps)
  })
})

describe('second guess', () => {
  it.each(['easy', 'medium'] as const)('%s: a miss is held, and RETRY reopens it', (d) => {
    let s = act(start(d), submit('nonsense'))
    expect(retryOffered(s)).toBe(true)
    expect(s.current).toBe(0)
    s = act(s, { type: 'RETRY', now: 1000 })
    expect(s).toMatchObject({ current: 0, help: { kind: 'retry', position: 0 } })
    s = act(s, submit('Alaska', 2000))
    expect(roundScore(s)).toBe(1)
    expect(s.current).toBe(1)
  })

  it('is once a round: the next miss moves on', () => {
    const s = act(start('medium'), submit('nonsense'), { type: 'RETRY', now: 1000 }, submit('no'))
    expect(retryOffered(s)).toBe(false)
    expect(s.current).toBe(1)
  })

  it('moving on keeps it for later', () => {
    const s = act(start('medium'), submit('no'), { type: 'CONTINUE', now: 1000 }, submit('no'))
    expect(s.current).toBe(1)
    expect(retryOffered(s)).toBe(true)
  })

  it('is not offered after a scoring answer, or on Mixed', () => {
    expect(retryOffered(act(start('easy'), submit('Alaska')))).toBe(false)
    expect(retryOffered(act(start('mixed'), submit('nonsense')))).toBe(false)
  })

  it('skips, moves, answers and helps wait for the choice', () => {
    const s = act(start('easy'), submit('nonsense'))
    const waiting: RoundAction[] = [
      { type: 'SKIP', now: 1500 },
      { type: 'GOTO', index: 1, now: 1500 },
      submit('Alaska', 1500),
      { type: 'HELP', kind: 'time', now: 1500 },
    ]
    for (const action of waiting) expect(act(s, action)).toBe(s)
  })

  it('is offered on the last question too, and declining completes the round', () => {
    const s = act(start('medium'), submit('Alaska'), submit('Sun'), submit('nonsense'))
    expect(s.phase).toBe('playing')
    const done = act(s, { type: 'CONTINUE', now: 1000 })
    expect(done).toMatchObject({ phase: 'finished', endReason: 'completed' })
  })

  it('a miss still on offer survives a reload', () => {
    const snap = toSnapshot(act(start('easy'), submit('nonsense'))) as RoundSnapshot
    const out = resumeRound(snap, three, 5000)
    expect(out.kind).toBe('resumed')
    if (out.kind === 'resumed') expect(retryOffered(out.state)).toBe(true)
  })

  it('RETRY after the deadline ends the round with the miss kept', () => {
    const s = act(start('medium'), submit('nonsense', 89_999), { type: 'RETRY', now: 200_000 })
    expect(s.endReason).toBe('expired')
    expect(kinds(s)).toEqual(['none', 'unanswered', 'unanswered'])
  })
})

describe('extra time and the clue (Easy)', () => {
  it('extra time moves the deadline and the stored length', () => {
    const s = act(start('easy'), { type: 'HELP', kind: 'time', now: 5000 })
    expect(remainingMs(s, 5000)).toBe(175_000 + EXTRA_TIME_MS)
    expect(toRoundResult(act(s, { type: 'FINISH', now: 6000 }))?.durationMs).toBe(210_000)
  })

  it('the clue is the first letter of the #5 answer', () => {
    const s = act(start('easy'), { type: 'HELP', kind: 'clue', now: 5000 })
    const fifth = states.answers.find((a) => a.rank === 5)?.canonical ?? ''
    expect(s.help).toEqual({ kind: 'clue', position: 0, clue: fifth[0] })
  })

  it('ignores a leading "The" in a clue', () => {
    expect(firstLetterOf('The Beatles')).toBe('B')
    expect(firstLetterOf('Theodore Roosevelt')).toBe('T')
    expect(firstLetterOf('Élan')).toBe('É')
  })

  it('one help a round, so using one gives up the others', () => {
    const s = act(start('easy'), { type: 'HELP', kind: 'clue', now: 5000 })
    expect(act(s, { type: 'HELP', kind: 'time', now: 6000 })).toBe(s)
    expect(retryOffered(act(s, submit('nonsense')))).toBe(false)
  })

  it.each(['medium', 'hard', 'mixed'] as const)('%s has neither', (d) => {
    const s = start(d)
    expect(act(s, { type: 'HELP', kind: 'time', now: 1 })).toBe(s)
    expect(act(s, { type: 'HELP', kind: 'clue', now: 1 })).toBe(s)
  })
})

describe('Hard: a miss halves the points so far (ADR-0035)', () => {
  const at = (rank: number) => states.answers.find((a) => a.rank === rank)!.canonical // ten ranks each
  const six = Array.from({ length: 6 }, (_, i): Question => ({ ...states, id: `q${i}` }))
  /** Plays the ranks in order; 0 is a miss. */
  const play = (ranks: readonly number[]) =>
    act(
      start('hard', { questions: six }),
      ...ranks.map((r, i) => submit(r === 0 ? 'nonsense' : at(r), (i + 1) * 1000)),
    )

  it.each([
    ['a miss with nothing won costs nothing', [0, 9], [undefined, undefined], 9],
    ['points won after a miss are whole', [8, 0, 7], [undefined, 4, undefined], 11],
    ['the odd point stays', [9, 0], [undefined, 4], 5],
    ['a single point is kept', [1, 0], [undefined, undefined], 1],
    ['each miss halves what is left', [8, 0, 0, 0], [undefined, 4, 2, 1], 1],
  ])('%s', (_name, ranks, lost, score) => {
    const s = play(ranks)
    expect(s.phase).toBe('playing')
    expect(s.slots.slice(0, ranks.length).map((x) => x.record?.lost)).toEqual(lost)
    expect(roundScore(s)).toBe(score)
  })

  it('all six questions are played, and the result keeps what each miss took', () => {
    const result = toRoundResult(play([10, 0, 6, 0, 3, 0]))
    // 10, 5, 11, 6, 9, 5
    expect(result).toMatchObject({ endReason: 'completed', score: 5 })
    expect(result?.records.map((r) => r.lost ?? 0)).toEqual([0, 5, 0, 5, 0, 4])
  })

  it.each(['easy', 'medium', 'mixed'] as const)('%s loses nothing', (d) => {
    const s = act(start(d), submit('Alaska'), submit('nonsense', 2000))
    expect(s.slots[1]?.record?.lost).toBeUndefined()
    expect(roundScore(s)).toBe(1)
  })

  it('a round wiped before the change still scores 0', () => {
    expect(roundScore({ ...play([9, 0]), endReason: 'busted' })).toBe(0)
  })

  it('skipping and ending early are safe', () => {
    const s = act(start('hard'), submit('Alaska'), { type: 'SKIP', now: 2000 })
    const done = act(s, { type: 'FINISH', now: 3000 })
    expect(done.endReason).toBe('ended')
    expect(roundScore(done)).toBe(1)
  })

  it('an ambiguous answer scores 0 without costing points', () => {
    const [first, second] = states.answers
    const vague: Question = {
      ...states,
      answers: states.answers.map((a) =>
        a === first || a === second ? { ...a, aliases: [...(a.aliases ?? []), 'big one'] } : a,
      ),
    }
    expect(matchAnswer('big one', vague).kind).toBe('ambiguous')
    const s = act(start('hard', { questions: [vague, ...three.slice(1)] }), submit('big one'))
    expect(s.phase).toBe('playing')
    expect(s.current).toBe(1)
  })

  it('the clock drops a half-typed answer, so it cannot cost points', () => {
    const s = act(
      start('hard'),
      submit('Alaska'),
      { type: 'CONTINUE', now: 1000 },
      { type: 'SET_DRAFT', text: 'nonsen' },
      { type: 'EXPIRE', now: durationFor('hard') },
    )
    expect(s.endReason).toBe('expired')
    expect(roundScore(s)).toBe(1)
  })

  const LATE = durationFor('hard') + 100
  it('an answer locked in as time runs out still counts, either way', () => {
    expect(roundScore(act(start('hard'), submit('Alaska', LATE)))).toBe(1)
    const missed = act(
      start('hard', { questions: six }),
      submit(at(8)),
      { type: 'CONTINUE', now: 1000 },
      submit('nonsense', LATE),
    )
    expect(missed.endReason).toBe('expired')
    expect(roundScore(missed)).toBe(4)
  })
})

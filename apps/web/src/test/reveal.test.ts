import { describe, expect, it } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import {
  REVEAL_MAX_RANK,
  canUseHelp,
  createRound,
  matchAnswer,
  namesRevealed,
  resumeRound,
  retryOffered,
  revealRankOf,
  roundReducer,
  roundScore,
  suggestionFor,
  toRoundResult,
  toSnapshot,
  type Question,
  type RoundAction,
  type RoundConfig,
  type RoundSnapshot,
  type RoundState,
} from '@t10/domain'

// ADR-0055: one answer from the top 5 is shown, and the player names another.

const states = seedQuestions.find((q) => q.id === 'geo-us-states-by-total-area') as Question
const six = Array.from({ length: 6 }, (_, i): Question => ({ ...states, id: `q${i}` }))
const at = (rank: number) => states.answers.find((a) => a.rank === rank)?.canonical ?? ''
const shownRank = revealRankOf('q0')
const shown = at(shownRank)
/** A Top 10 answer that isn't the one shown. */
const other = 9

const start = (difficulty: RoundConfig['difficulty'], over: Partial<RoundConfig> = {}) =>
  roundReducer(
    createRound({
      roundId: `unl-${difficulty}`,
      mode: 'unlimited',
      difficulty,
      timing: 'timed',
      questions: six,
      ...over,
    }),
    { type: 'START', now: 0 },
  )
const act = (s: RoundState, ...actions: RoundAction[]) => actions.reduce(roundReducer, s)
const submit = (text: string, now = 2000): RoundAction => ({ type: 'SUBMIT', text, now })
const reveal: RoundAction = { type: 'HELP', kind: 'reveal', now: 1000 }

describe('who can reveal an answer', () => {
  it.each([
    ['easy', true],
    ['medium', true],
    ['hard', false],
    ['mixed', false],
  ] as const)('%s: %s', (difficulty, can) => {
    const s = start(difficulty)
    expect(canUseHelp(s, 'reveal')).toBe(can)
    if (can)
      expect(act(s, reveal).reveal).toEqual({
        position: 0,
        answer: { rank: shownRank, canonical: shown },
      })
    else expect(act(s, reveal)).toBe(s)
  })

  it('works without a clock, and costs no time with one', () => {
    expect(canUseHelp(start('easy', { timing: 'relaxed' }), 'reveal')).toBe(true)
    const s = start('medium')
    expect(act(s, reveal).endsAt).toBe(s.endsAt)
  })

  it('once a round', () => {
    const s = act(start('medium'), reveal, { type: 'SKIP', now: 1500 })
    expect(s.current).toBe(1)
    expect(act(s, { ...reveal, now: 1600 })).toBe(s)
  })

  it('Easy: it or extra time, and every question keeps its second guess', () => {
    const revealed = act(start('easy'), reveal)
    expect(act(revealed, { type: 'HELP', kind: 'time', now: 1500 })).toBe(revealed)
    expect(retryOffered(act(revealed, submit('nonsense')))).toBe(true)
    const longer = act(start('easy'), { type: 'HELP', kind: 'time', now: 500 })
    expect(act(longer, reveal)).toBe(longer)
  })

  it.each(['reveal first', 'second guess first'])('Medium has both: %s', (order) => {
    const retry: RoundAction[] = [submit('nonsense'), { type: 'RETRY', now: 3000 }]
    const last = { ...reveal, now: 4000 }
    const s = act(
      start('medium'),
      ...(order === 'reveal first' ? [reveal, ...retry] : [...retry, last]),
    )
    expect(s.help).toEqual({ kind: 'retry', position: 0 })
    expect(s.reveal?.answer?.canonical).toBe(shown)
    const scored = act(s, submit(at(other), 5000))
    expect(roundScore(scored)).toBe(other)
  })

  it('not while a miss waits for the second guess', () => {
    const held = act(start('medium'), submit('nonsense'))
    expect(canUseHelp(held, 'reveal')).toBe(false)
    expect(act(held, { ...reveal, now: 3000 })).toBe(held)
  })

  it('not once time is up', () => {
    expect(act(start('medium'), { ...reveal, now: 180_000 })).toMatchObject({
      phase: 'finished',
      reveal: null,
    })
  })

  it('not on a server that predates it', () => {
    expect(canUseHelp({ ...start('medium'), reveal: undefined }, 'reveal')).toBe(false)
  })
})

describe('the answer shown', () => {
  const s = act(start('medium'), reveal)

  it.each([shown, shown.toUpperCase(), ` ${shown} `])(
    '"%s" is not scored and not a miss',
    (text) => {
      expect(act(s, submit(text))).toBe(s)
      // However many suggestions the question has had.
      expect(suggestionFor(s, text, 2000, 99)).toEqual({ kind: 'revealed', text: shown })
    },
  )

  it('scores as usual on any other question', () => {
    const next = act(s, { type: 'SKIP', now: 1500 })
    expect(namesRevealed(next, shown)).toBe(false)
    expect(roundScore(act(next, submit(shown)))).toBe(shownRank)
  })

  it('is there again after skipping and coming back', () => {
    const back = act(s, { type: 'SKIP', now: 1500 }, { type: 'GOTO', index: 0, now: 1600 })
    expect(back.reveal?.position).toBe(back.current)
    expect(act(back, submit(shown))).toBe(back)
  })

  it('left in the box when time runs out, it is dropped and not a miss', () => {
    const over = act(s, { type: 'EXPIRE', now: 180_000, draft: shown })
    expect(toRoundResult(over)?.records[0]?.result.kind).toBe('unanswered')
    const late = act(s, submit(shown, 180_000))
    expect(late).toMatchObject({ phase: 'finished', endReason: 'expired' })
    expect(toRoundResult(late)?.records[0]?.result.kind).toBe('unanswered')
  })

  it('another answer in the box when time runs out still scores', () => {
    expect(roundScore(act(s, { type: 'EXPIRE', now: 180_000, draft: at(other) }))).toBe(other)
  })

  it('survives a reload, and a round saved before the reveal can still use it', () => {
    const snapshot = toSnapshot(s) as RoundSnapshot
    const again = resumeRound(JSON.parse(JSON.stringify(snapshot)) as RoundSnapshot, six, 3000)
    expect(again).toMatchObject({ kind: 'resumed', state: { reveal: s.reveal } })
    const old: RoundSnapshot = { ...snapshot }
    delete old.reveal
    const before = resumeRound(old, six, 3000)
    expect(before.kind === 'resumed' && canUseHelp(before.state, 'reveal')).toBe(true)
  })
})

describe('every question in play', () => {
  const inPlay = seedQuestions.filter((q) => q.verification.approvalStatus !== 'retired')
  const revealedOn = (q: Question) => act(start('medium', { questions: [q] }), reveal)

  it('spreads the ranks over 1 to 5', () => {
    const counts = new Map<number, number>()
    for (const q of inPlay)
      counts.set(revealRankOf(q.id), (counts.get(revealRankOf(q.id)) ?? 0) + 1)
    expect([...counts.keys()].sort()).toEqual([1, 2, 3, 4, 5])
    for (const n of counts.values())
      expect(n / inPlay.length).toBeGreaterThan(0.7 / REVEAL_MAX_RANK)
  })

  it('knows the answer it shows, and never takes another for it', () => {
    const wrong: string[] = []
    for (const q of inPlay) {
      const s = revealedOn(q)
      const name = s.reveal?.answer?.canonical ?? ''
      if (!name || !namesRevealed(s, name)) wrong.push(`${q.id}: "${name}" would be scored`)
      for (const a of [...q.answers, ...q.extraAnswers]) {
        if (a.rank === s.reveal?.answer?.rank) continue
        for (const text of [a.canonical, ...a.aliases]) {
          const match = matchAnswer(text, q)
          // A title two answers share counts as the lower-scoring one (ADR-0025).
          if (match.kind === 'ranked' && match.rank !== a.rank) continue
          if (namesRevealed(s, text)) wrong.push(`${q.id}: "${text}" is taken for "${name}"`)
        }
      }
    }
    expect(wrong).toEqual([])
  }, 30_000)
})

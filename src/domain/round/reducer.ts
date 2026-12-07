import { matchAnswer } from '../matching/matchAnswer'
import { pointsForResult } from '../scoring'
import type { Question } from '../question'
import {
  ROUND_DURATION_MS,
  type AnswerRecord,
  type AnswerResult,
  type RoundAction,
  type RoundConfig,
  type RoundResult,
  type RoundSnapshot,
  type RoundState,
} from './types'

export function createRound(config: RoundConfig): RoundState {
  return {
    phase: 'intro',
    config,
    startedAt: null,
    endsAt: null,
    finishedAt: null,
    endReason: null,
    records: [],
    draft: '',
  }
}

const durationOf = (config: RoundConfig) => config.durationMs ?? ROUND_DURATION_MS

export function currentQuestion(state: RoundState): Question | undefined {
  return state.phase === 'playing' ? state.config.questions[state.records.length] : undefined
}

/** Milliseconds left, derived from the deadline. Null when the round has no deadline. */
export function remainingMs(state: RoundState, now: number): number | null {
  return state.endsAt === null ? null : Math.max(0, state.endsAt - now)
}

export function roundScore(state: Pick<RoundState, 'records'>): number {
  return state.records.reduce((sum, r) => sum + r.points, 0)
}

function record(
  question: Question,
  input: string,
  result: AnswerResult,
  atMs: number,
): AnswerRecord {
  return { questionId: question.id, input, result, points: pointsForResult(result), atMs }
}

function elapsed(state: RoundState, now: number): number {
  const start = state.startedAt ?? now
  const capped = state.endsAt === null ? now : Math.min(now, state.endsAt)
  return Math.max(0, capped - start)
}

function finish(
  state: RoundState,
  records: AnswerRecord[],
  at: number,
  reason: 'completed' | 'expired',
): RoundState {
  return { ...state, phase: 'finished', records, draft: '', finishedAt: at, endReason: reason }
}

function isPastDeadline(state: RoundState, now: number): boolean {
  return state.endsAt !== null && now >= state.endsAt
}

/** Records the current question (if any) then marks every remaining question unanswered. */
function expire(state: RoundState, draft: string, endsAt: number): RoundState {
  const questions = state.config.questions
  const duration = durationOf(state.config)
  const records = [...state.records]
  const text = draft.trim()
  const current = questions[records.length]
  if (current) {
    const result: AnswerResult = text ? matchAnswer(text, current) : { kind: 'unanswered' }
    records.push(record(current, text, result, duration))
  }
  for (let i = records.length; i < questions.length; i++) {
    records.push(record(questions[i] as Question, '', { kind: 'unanswered' }, duration))
  }
  return finish(state, records, endsAt, 'expired')
}

function advance(state: RoundState, rec: AnswerRecord, now: number): RoundState {
  const records = [...state.records, rec]
  if (records.length >= state.config.questions.length)
    return finish(state, records, now, 'completed')
  return { ...state, records, draft: '' }
}

export function roundReducer(state: RoundState, action: RoundAction): RoundState {
  switch (action.type) {
    case 'START': {
      if (state.phase !== 'intro') return state
      const started: RoundState = {
        ...state,
        phase: 'playing',
        startedAt: action.now,
        endsAt: state.config.timing === 'timed' ? action.now + durationOf(state.config) : null,
      }
      return state.config.questions.length === 0
        ? finish(started, [], action.now, 'completed')
        : started
    }
    case 'SET_DRAFT':
      return state.phase === 'playing' ? { ...state, draft: action.text } : state
    case 'SUBMIT': {
      const question = currentQuestion(state)
      const text = action.text.trim()
      if (!question || !text) return state
      if (isPastDeadline(state, action.now)) return expire(state, text, state.endsAt as number)
      const result = matchAnswer(text, question)
      return advance(state, record(question, text, result, elapsed(state, action.now)), action.now)
    }
    case 'SKIP': {
      const question = currentQuestion(state)
      if (!question) return state
      if (isPastDeadline(state, action.now))
        return expire(state, state.draft, state.endsAt as number)
      return advance(
        state,
        record(question, '', { kind: 'skipped' }, elapsed(state, action.now)),
        action.now,
      )
    }
    case 'EXPIRE': {
      if (state.phase !== 'playing' || state.endsAt === null || action.now < state.endsAt)
        return state
      return expire(state, action.draft ?? state.draft, state.endsAt)
    }
  }
}

export function toSnapshot(state: RoundState): RoundSnapshot | null {
  if (state.phase !== 'playing' || state.startedAt === null) return null
  const { config } = state
  return {
    roundId: config.roundId,
    mode: config.mode,
    ...(config.dateKey !== undefined && { dateKey: config.dateKey }),
    difficulty: config.difficulty,
    timing: config.timing,
    questionIds: config.questions.map((q) => q.id),
    startedAt: state.startedAt,
    endsAt: state.endsAt,
    records: [...state.records],
    draft: state.draft,
  }
}

export function toRoundResult(state: RoundState): RoundResult | null {
  if (
    state.phase !== 'finished' ||
    state.startedAt === null ||
    state.finishedAt === null ||
    !state.endReason
  ) {
    return null
  }
  const { config } = state
  return {
    roundId: config.roundId,
    mode: config.mode,
    ...(config.dateKey !== undefined && { dateKey: config.dateKey }),
    difficulty: config.difficulty,
    timing: config.timing,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    endReason: state.endReason,
    score: roundScore(state),
    maxScore: state.config.questions.length * 10,
    questionIds: config.questions.map((q) => q.id),
    records: [...state.records],
  }
}

export type ResumeOutcome =
  | { kind: 'resumed'; state: RoundState }
  /** Daily past its deadline: closed with the records so far (ADR-0004). */
  | { kind: 'finalised'; state: RoundState }
  /** Unlimited past its deadline: dropped, not counted in stats. */
  | { kind: 'discarded' }
  /** Snapshot and supplied questions disagree. */
  | { kind: 'invalid' }

/** `questions` must be the snapshot's questions in `questionIds` order. */
export function resumeRound(
  snapshot: RoundSnapshot,
  questions: readonly Question[],
  now: number,
): ResumeOutcome {
  const sameQuestions =
    questions.length === snapshot.questionIds.length &&
    questions.every((q, i) => q.id === snapshot.questionIds[i])
  if (!sameQuestions || snapshot.records.length > questions.length) return { kind: 'invalid' }

  const base: RoundState = {
    phase: 'playing',
    config: {
      roundId: snapshot.roundId,
      mode: snapshot.mode,
      ...(snapshot.dateKey !== undefined && { dateKey: snapshot.dateKey }),
      difficulty: snapshot.difficulty,
      timing: snapshot.timing,
      questions,
    },
    startedAt: snapshot.startedAt,
    endsAt: snapshot.endsAt,
    finishedAt: null,
    endReason: null,
    records: snapshot.records,
    draft: snapshot.draft,
  }
  if (snapshot.records.length >= questions.length) {
    const lastAt = snapshot.records.at(-1)?.atMs ?? 0
    const done = finish(base, [...snapshot.records], snapshot.startedAt + lastAt, 'completed')
    return { kind: 'finalised', state: done }
  }
  if (snapshot.endsAt === null || now < snapshot.endsAt) return { kind: 'resumed', state: base }
  if (snapshot.mode === 'unlimited') return { kind: 'discarded' }
  return { kind: 'finalised', state: expire(base, '', snapshot.endsAt) }
}

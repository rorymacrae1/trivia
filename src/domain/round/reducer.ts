import { matchAnswer } from '../matching/matchAnswer'
import { pointsForResult } from '../scoring'
import type { Question } from '../question'
import {
  durationFor,
  type AnswerRecord,
  type AnswerResult,
  type EndReason,
  type QuestionSlot,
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
    slots: config.questions.map(() => ({
      status: 'unanswered',
      skips: 0,
      lastSkipAtMs: null,
      record: null,
    })),
    current: 0,
    draft: '',
  }
}

/** Resolved round length; null for relaxed rounds. */
export function roundDurationMs(config: RoundConfig): number | null {
  if (config.timing === 'relaxed') return null
  return config.durationMs ?? durationFor(config.difficulty)
}

export function currentQuestion(state: RoundState): Question | undefined {
  return state.phase === 'playing' ? state.config.questions[state.current] : undefined
}

const isPending = (slot: QuestionSlot) => slot.status !== 'answered'

export function pendingCount(slots: readonly QuestionSlot[]): number {
  return slots.filter(isPending).length
}

/**
 * Where to go after leaving `from`: the frontier (first unanswered) if any, otherwise the next
 * skipped question cyclically after `from`. Null when nothing is pending.
 */
export function nextPending(slots: readonly QuestionSlot[], from: number): number | null {
  const frontier = slots.findIndex((s) => s.status === 'unanswered')
  if (frontier >= 0) return frontier
  for (let step = 1; step < slots.length; step++) {
    const i = (from + step) % slots.length
    if (slots[i]?.status === 'skipped') return i
  }
  return null
}

/** Skip needs another pending question to move to. */
export function canSkip(state: RoundState): boolean {
  return (
    state.phase === 'playing' && state.slots.some((s, i) => i !== state.current && isPending(s))
  )
}

/** Manual revisits are limited to skipped questions. */
export function canGoto(state: RoundState, index: number): boolean {
  return (
    state.phase === 'playing' && index !== state.current && state.slots[index]?.status === 'skipped'
  )
}

/** Milliseconds left, derived from the deadline. Null when the round has no deadline. */
export function remainingMs(state: RoundState, now: number): number | null {
  return state.endsAt === null ? null : Math.max(0, state.endsAt - now)
}

export function roundScore(state: Pick<RoundState, 'slots'>): number {
  return state.slots.reduce((sum, s) => sum + (s.record?.points ?? 0), 0)
}

function record(
  question: Question,
  input: string,
  result: AnswerResult,
  atMs: number,
  skips: number,
): AnswerRecord {
  return { questionId: question.id, input, result, points: pointsForResult(result), atMs, skips }
}

/** One record per question in question order; unanswered and skipped slots become 0-point records. */
export function toFinalRecords(
  state: Pick<RoundState, 'slots' | 'config' | 'startedAt' | 'finishedAt'>,
): AnswerRecord[] {
  const duration = roundDurationMs(state.config)
  const endAt =
    duration ?? Math.max(0, (state.finishedAt ?? state.startedAt ?? 0) - (state.startedAt ?? 0))
  return state.slots.map((slot, i): AnswerRecord => {
    if (slot.record) return slot.record
    const questionId = (state.config.questions[i] as Question).id
    return slot.status === 'skipped'
      ? {
          questionId,
          input: '',
          result: { kind: 'skipped' },
          points: 0,
          atMs: slot.lastSkipAtMs ?? 0,
          skips: slot.skips,
        }
      : {
          questionId,
          input: '',
          result: { kind: 'unanswered' },
          points: 0,
          atMs: endAt,
          skips: slot.skips,
        }
  })
}

function elapsed(state: RoundState, now: number): number {
  const start = state.startedAt ?? now
  const capped = state.endsAt === null ? now : Math.min(now, state.endsAt)
  return Math.max(0, capped - start)
}

function finish(
  state: RoundState,
  slots: readonly QuestionSlot[],
  at: number,
  reason: EndReason,
): RoundState {
  return { ...state, phase: 'finished', slots, draft: '', finishedAt: at, endReason: reason }
}

function isPastDeadline(state: RoundState, now: number): boolean {
  return state.endsAt !== null && now >= state.endsAt
}

const replaceSlot = (slots: readonly QuestionSlot[], index: number, slot: QuestionSlot) =>
  slots.map((s, i) => (i === index ? slot : s))

/** Marks `index` skipped (answered slots are untouched). */
function leave(slots: readonly QuestionSlot[], index: number, atMs: number) {
  const slot = slots[index]
  if (!slot || slot.status === 'answered') return slots
  return replaceSlot(slots, index, {
    ...slot,
    status: 'skipped',
    skips: slot.skips + 1,
    lastSkipAtMs: atMs,
  })
}

/** Moves to the next pending question, or completes the round when none is left. */
function moveOn(state: RoundState, slots: readonly QuestionSlot[], now: number): RoundState {
  const next = nextPending(slots, state.current)
  if (next === null) return finish(state, slots, now, 'completed')
  return { ...state, slots, current: next, draft: '' }
}

/** Scores the draft against `current` (if still open), then finalises the round. */
function expire(state: RoundState, draft: string, endsAt: number): RoundState {
  const question = state.config.questions[state.current]
  const slot = state.slots[state.current]
  const text = draft.trim()
  let slots = state.slots
  if (question && slot && slot.status !== 'answered' && text) {
    const rec = record(
      question,
      text,
      matchAnswer(text, question),
      roundDurationMs(state.config) ?? 0,
      slot.skips,
    )
    slots = replaceSlot(slots, state.current, { ...slot, status: 'answered', record: rec })
  }
  return finish(state, slots, endsAt, 'expired')
}

export function roundReducer(state: RoundState, action: RoundAction): RoundState {
  switch (action.type) {
    case 'START': {
      if (state.phase !== 'intro') return state
      const duration = roundDurationMs(state.config)
      const started: RoundState = {
        ...state,
        phase: 'playing',
        startedAt: action.now,
        endsAt: duration === null ? null : action.now + duration,
        current: 0,
      }
      return state.config.questions.length === 0
        ? finish(started, [], action.now, 'completed')
        : started
    }
    case 'SET_DRAFT':
      return state.phase === 'playing' ? { ...state, draft: action.text } : state
    case 'SUBMIT': {
      const question = currentQuestion(state)
      const slot = state.slots[state.current]
      const text = action.text.trim()
      if (!question || !slot || slot.status === 'answered' || !text) return state
      if (isPastDeadline(state, action.now)) return expire(state, text, state.endsAt as number)
      const rec = record(
        question,
        text,
        matchAnswer(text, question),
        elapsed(state, action.now),
        slot.skips,
      )
      const slots = replaceSlot(state.slots, state.current, {
        ...slot,
        status: 'answered',
        record: rec,
      })
      return moveOn(state, slots, action.now)
    }
    case 'SKIP': {
      if (state.phase !== 'playing') return state
      if (isPastDeadline(state, action.now))
        return expire(state, state.draft, state.endsAt as number)
      if (!canSkip(state)) return state
      const slots = leave(state.slots, state.current, elapsed(state, action.now))
      return moveOn(state, slots, action.now)
    }
    case 'GOTO': {
      if (!canGoto(state, action.index)) return state
      if (isPastDeadline(state, action.now))
        return expire(state, state.draft, state.endsAt as number)
      const slots = leave(state.slots, state.current, elapsed(state, action.now))
      return { ...state, slots, current: action.index, draft: '' }
    }
    case 'FINISH': {
      if (state.phase !== 'playing' || state.slots.some((s) => s.status === 'unanswered'))
        return state
      if (isPastDeadline(state, action.now))
        return expire(state, state.draft, state.endsAt as number)
      return finish(state, state.slots, action.now, 'ended')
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
    durationMs: roundDurationMs(config),
    slots: [...state.slots],
    current: state.current,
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
    durationMs: roundDurationMs(config),
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    endReason: state.endReason,
    score: roundScore(state),
    maxScore: state.config.questions.length * 10,
    questionIds: config.questions.map((q) => q.id),
    records: toFinalRecords(state),
  }
}

export type ResumeOutcome =
  | { kind: 'resumed'; state: RoundState }
  /** Daily past its deadline: closed with the saved draft scored (ADR-0006). */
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
  if (!sameQuestions || !validSlots(snapshot.slots, questions)) return { kind: 'invalid' }
  if (questions.length > 0 && !(snapshot.current >= 0 && snapshot.current < questions.length))
    return { kind: 'invalid' }

  const base: RoundState = {
    phase: 'playing',
    config: {
      roundId: snapshot.roundId,
      mode: snapshot.mode,
      ...(snapshot.dateKey !== undefined && { dateKey: snapshot.dateKey }),
      difficulty: snapshot.difficulty,
      timing: snapshot.timing,
      durationMs: snapshot.durationMs,
      questions,
    },
    startedAt: snapshot.startedAt,
    endsAt: snapshot.endsAt,
    finishedAt: null,
    endReason: null,
    slots: snapshot.slots,
    current: snapshot.current,
    draft: snapshot.draft,
  }
  if (pendingCount(snapshot.slots) === 0) {
    const lastAt = Math.max(0, ...snapshot.slots.map((s) => s.record?.atMs ?? 0))
    return {
      kind: 'finalised',
      state: finish(base, snapshot.slots, snapshot.startedAt + lastAt, 'completed'),
    }
  }
  if (snapshot.slots[snapshot.current]?.status === 'answered') return { kind: 'invalid' }
  if (snapshot.endsAt === null || now < snapshot.endsAt) return { kind: 'resumed', state: base }
  if (snapshot.mode === 'unlimited') return { kind: 'discarded' }
  return { kind: 'finalised', state: expire(base, snapshot.draft, snapshot.endsAt) }
}

/** Invariants 1, 2 and 4 of ADR-0006: record iff answered, matching ids, unanswered is a suffix. */
function validSlots(slots: readonly QuestionSlot[], questions: readonly Question[]): boolean {
  if (slots.length !== questions.length) return false
  let seenUnanswered = false
  return slots.every((slot, i) => {
    if ((slot.record !== null) !== (slot.status === 'answered')) return false
    if (slot.record && slot.record.questionId !== questions[i]?.id) return false
    if (slot.status === 'unanswered') seenUnanswered = true
    else if (seenUnanswered) return false
    return true
  })
}

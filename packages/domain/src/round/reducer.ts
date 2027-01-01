import { matchAnswer } from '../matching/matchAnswer'
import { suggestAnswer, type Suggestion } from '../matching/suggest'
import { pointsForResult } from '../scoring'
import type { Question } from '../question'
import {
  EXTRA_TIME_MS,
  SUGGESTIONS_PER_QUESTION,
  clueFor,
  helpsFor,
  isMiss,
  isWrong,
  mayRetry,
  mayReveal,
  missResets,
  retriesFor,
  revealRankOf,
} from './rules'
import {
  REST_MAX_MS,
  START_WAIT_MAX_MS,
  durationFor,
  type AnswerRecord,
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
    pausedAt: null,
    pausedMs: 0,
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
    help: null,
    reveal: null,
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

/** A miss is held open: the player may take a second guess (RETRY) or move on (CONTINUE). ADR-0020. */
export function retryOffered(state: Pick<RoundState, 'phase' | 'slots' | 'current'>): boolean {
  return state.phase === 'playing' && state.slots[state.current]?.status === 'answered'
}

/** Helps are for an open question. Easy has one a round; Medium's reveal is apart from its second guess (ADR-0055). */
export function canUseHelp(state: RoundState, kind: 'time' | 'clue' | 'reveal'): boolean {
  if (state.phase !== 'playing' || retryOffered(state)) return false
  if (kind === 'reveal') return mayReveal(state)
  return state.help === null && !state.reveal && helpsFor(state.config).includes(kind)
}

/**
 * `text` is the answer this question has revealed, or so close to it that it can only mean that one. It is never
 * scored, and never a miss: the player is asked for another (ADR-0055).
 */
export function namesRevealed(
  state: Pick<RoundState, 'reveal' | 'current' | 'config'>,
  text: string,
): boolean {
  const question = state.config.questions[state.current]
  if (!question || state.reveal?.position !== state.current) return false
  const isIt = (typed: string) => {
    const match = matchAnswer(typed, question)
    return match.kind === 'ranked' && match.rank === state.reveal?.answer?.rank
  }
  if (isIt(text)) return true
  const suggestion = suggestAnswer(text, question)
  return suggestion?.kind === 'near' && isIt(suggestion.text)
}

type Rest = Pick<RoundState, 'startedAt' | 'pausedAt'>

/** The clock has been stopped since the round was created: the questions aren't on screen yet (ADR-0052). */
export function waitingToStart(state: Rest): boolean {
  return state.pausedAt !== null && state.pausedAt === state.startedAt
}

/** The longest the running rest stops the clock for. */
export function restMaxMs(state: Rest): number {
  return waitingToStart(state) ? START_WAIT_MAX_MS : REST_MAX_MS
}

const restAt = (state: Rest, now: number) =>
  state.pausedAt === null ? 0 : Math.min(restMaxMs(state), Math.max(0, now - state.pausedAt))

/**
 * The deadline as of `now` (ADR-0010 §3a): `endsAt` plus the running rest, which stops the clock for at most
 * `restMaxMs`. Null when the round has no deadline.
 */
export function deadlineAt(
  state: Pick<RoundState, 'startedAt' | 'endsAt' | 'pausedAt'>,
  now: number,
): number | null {
  return state.endsAt === null ? null : state.endsAt + restAt(state, now)
}

/** Milliseconds left, derived from the deadline. Null when the round has no deadline. */
export function remainingMs(state: RoundState, now: number): number | null {
  const deadline = deadlineAt(state, now)
  return deadline === null ? null : Math.max(0, deadline - now)
}

/** Ends a running rest at `now`, crediting at most `restMaxMs`. Same state when there is none. */
export function endRest(state: RoundState, now: number): RoundState {
  if (state.pausedAt === null) return state
  const rest = restAt(state, now)
  return {
    ...state,
    pausedAt: null,
    pausedMs: state.pausedMs + rest,
    endsAt: state.endsAt === null ? null : state.endsAt + rest,
  }
}

/** Points won less points lost to misses on Hard (ADR-0035). A busted round scores 0, whatever its answers earned. */
export function roundScore(
  state: Pick<RoundState, 'slots'> & Partial<Pick<RoundState, 'endReason'>>,
): number {
  if (state.endReason === 'busted') return 0
  return state.slots.reduce((sum, s) => sum + (s.record?.points ?? 0) - (s.record?.lost ?? 0), 0)
}

/** Scores `input` on `question`. A miss on Hard takes everything the round has won so far (ADR-0035). */
function record(
  state: RoundState,
  question: Question,
  input: string,
  atMs: number,
  skips: number,
): AnswerRecord {
  const result = matchAnswer(input, question)
  const lost = missResets(state.config) && isWrong(result) ? roundScore(state) : 0
  return {
    questionId: question.id,
    input,
    result,
    points: pointsForResult(result),
    ...(lost > 0 && { lost }),
    atMs,
    skips,
  }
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

/** Play time since START, capped at the deadline. Rests are not play time. Call on a state with no running rest. */
function elapsed(state: RoundState, now: number): number {
  const start = state.startedAt ?? now
  const capped = state.endsAt === null ? now : Math.min(now, state.endsAt)
  return Math.max(0, capped - start - state.pausedMs)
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

/**
 * Scores the draft against `current` (if still open), then finalises the round. On Hard a half-typed answer is
 * dropped, so the clock can't cost points: only one the player locked in counts (ADR-0020).
 */
function expire(state: RoundState, draft: string, endsAt: number, lockedIn = false): RoundState {
  const question = state.config.questions[state.current]
  const slot = state.slots[state.current]
  const typed = missResets(state.config) && !lockedIn ? '' : draft.trim()
  const text = namesRevealed(state, typed) ? '' : typed
  let slots = state.slots
  if (question && slot && slot.status !== 'answered' && text) {
    const rec = record(state, question, text, roundDurationMs(state.config) ?? 0, slot.skips)
    slots = replaceSlot(slots, state.current, { ...slot, status: 'answered', record: rec })
  }
  return finish(state, slots, endsAt, 'expired')
}

export function roundReducer(state: RoundState, action: RoundAction): RoundState {
  if (action.type === 'START' || action.type === 'SET_DRAFT') return apply(state, action)
  // Every timed action ends a running rest first (ADR-0010 §3a), so a lost CONTINUE costs nothing.
  const rested = state.phase === 'playing' ? endRest(state, action.now) : state
  if (!retryOffered(rested)) return action.type === 'CONTINUE' ? rested : apply(rested, action)
  // A held miss: only RETRY keeps the question. Skips, moves and answers wait for the choice.
  switch (action.type) {
    case 'RETRY':
    case 'EXPIRE':
      return apply(rested, action)
    case 'CONTINUE':
    case 'FINISH': {
      if (isPastDeadline(rested, action.now)) return expire(rested, '', rested.endsAt as number)
      const moved = moveOn(rested, rested.slots, action.now)
      return action.type === 'FINISH' ? apply(moved, action) : moved
    }
    default:
      return state
  }
}

/**
 * What to say instead of scoring `text`, or null to score it (ADR-0033). Asked before SUBMIT. The clock keeps
 * running, and past the deadline there is no time to confirm, so the text is scored. `used` is how many
 * suggestions this question has had.
 */
export function suggestionFor(
  state: RoundState,
  text: string,
  now: number,
  used: number,
): Suggestion | null {
  const question = currentQuestion(state)
  const deadline = deadlineAt(state, now)
  if (!question || retryOffered(state)) return null
  if (deadline !== null && now >= deadline) return null
  // However often it is typed: it can't be scored, so it gives nothing away.
  if (namesRevealed(state, text))
    return { kind: 'revealed', text: state.reveal?.answer?.canonical ?? '' }
  if (used >= SUGGESTIONS_PER_QUESTION) return null
  return suggestAnswer(text, question)
}

/**
 * An answer locked in on Hard just too late to confirm (ADR-0033): it nearly fits, so scoring it as typed would
 * wipe the score for an answer the player would have been asked about. It is dropped, like a half-typed one (ADR-0020).
 */
export function droppedAtDeadline(state: RoundState, text: string): boolean {
  const question = currentQuestion(state)
  return (
    question !== undefined && missResets(state.config) && suggestAnswer(text, question) !== null
  )
}

function apply(state: RoundState, action: Exclude<RoundAction, { type: 'CONTINUE' }>): RoundState {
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
      if (isPastDeadline(state, action.now))
        return expire(state, text, state.endsAt as number, true)
      if (namesRevealed(state, text)) return state
      const rec = record(state, question, text, elapsed(state, action.now), slot.skips)
      const slots = replaceSlot(state.slots, state.current, {
        ...slot,
        status: 'answered',
        record: rec,
      })
      const held = isMiss(rec.result) && mayRetry(state, slot)
      const next = held ? { ...state, slots, draft: '' } : moveOn(state, slots, action.now)
      // The reveal of a scored answer is a rest on a timed round that goes on (ADR-0010 §3a).
      return next.phase === 'playing' && next.endsAt !== null
        ? // Never the start itself, which marks the wait before the first question (`waitingToStart`).
          { ...next, pausedAt: Math.max(action.now, (next.startedAt ?? 0) + 1) }
        : next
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
    case 'HELP': {
      if (!canUseHelp(state, action.kind)) return state
      if (isPastDeadline(state, action.now))
        return expire(state, state.draft, state.endsAt as number)
      const position = state.current
      if (action.kind === 'reveal') {
        const question = state.config.questions[position] as Question
        const rank = revealRankOf(question.id)
        const entry = question.answers.find((a) => a.rank === rank)
        return {
          ...state,
          reveal: {
            position,
            // The player's app has no answers on a round the server runs: it shows the one the server sends.
            ...(entry && { answer: { rank, canonical: entry.canonical } }),
          },
        }
      }
      if (action.kind === 'clue') {
        const clue = clueFor(state.config.questions[position] as Question)
        return { ...state, help: { kind: 'clue', position, clue } }
      }
      const duration = roundDurationMs(state.config)
      if (duration === null || state.endsAt === null) return state
      return {
        ...state,
        config: { ...state.config, durationMs: duration + EXTRA_TIME_MS },
        endsAt: state.endsAt + EXTRA_TIME_MS,
        help: { kind: 'time', position },
      }
    }
    case 'RETRY': {
      const slot = state.slots[state.current]
      if (!retryOffered(state) || !slot) return state
      if (isPastDeadline(state, action.now)) return expire(state, '', state.endsAt as number)
      const perQuestion = retriesFor(state.config) === 'question'
      return {
        ...state,
        slots: replaceSlot(state.slots, state.current, {
          ...slot,
          status: slot.skips > 0 ? 'skipped' : 'unanswered',
          record: null,
          ...(perQuestion && { retried: true }),
        }),
        draft: '',
        ...(!perQuestion && { help: { kind: 'retry', position: state.current } }),
      }
    }
    case 'FINISH': {
      if (state.phase !== 'playing') return state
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
    pausedAt: state.pausedAt,
    pausedMs: state.pausedMs,
    durationMs: roundDurationMs(config),
    slots: [...state.slots],
    current: state.current,
    draft: state.draft,
    help: state.help,
    reveal: state.reveal,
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
    ...(state.pausedMs > 0 && { pausedMs: state.pausedMs }),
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
    pausedAt: snapshot.pausedAt,
    pausedMs: snapshot.pausedMs,
    finishedAt: null,
    endReason: null,
    slots: snapshot.slots,
    current: snapshot.current,
    draft: snapshot.draft,
    help: snapshot.help,
    reveal: snapshot.reveal ?? null,
  }
  const currentSlot = snapshot.slots[snapshot.current]
  // A second guess still on offer survives a reload (ADR-0020).
  const held =
    currentSlot?.record != null && isMiss(currentSlot.record.result) && mayRetry(base, currentSlot)
  if (!held && pendingCount(snapshot.slots) === 0) {
    const lastAt = Math.max(0, ...snapshot.slots.map((s) => s.record?.atMs ?? 0))
    return {
      kind: 'finalised',
      state: finish(base, snapshot.slots, snapshot.startedAt + lastAt, 'completed'),
    }
  }
  if (!held && currentSlot?.status === 'answered') return { kind: 'invalid' }
  // A reload ends the rest after an answer (ADR-0010 §3a): the reveal is gone.
  const rested = endRest(base, now)
  if (rested.endsAt === null || now < rested.endsAt) return { kind: 'resumed', state: rested }
  if (snapshot.mode === 'unlimited') return { kind: 'discarded' }
  return { kind: 'finalised', state: expire(rested, snapshot.draft, rested.endsAt) }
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

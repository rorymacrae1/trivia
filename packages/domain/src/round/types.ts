import type { MatchResult } from '../matching/matchAnswer'
import type { Difficulty, Question } from '../question'
import type { RoundHelp, RoundReveal } from './rules'

export const QUESTIONS_PER_ROUND = 6

export const ROUND_DURATION_MS = {
  easy: 180_000,
  medium: 180_000,
  hard: 180_000,
  mixed: 180_000,
} as const
/**
 * Longest rest after an answer (ADR-0010 §3a, estimate): the clock stops during the reveal until the player
 * continues, for at most this long.
 */
export const REST_MAX_MS = 15_000
/** Longest slow send or slow reply the clock gives back, each time (ADR-0054, estimate). */
export const CHECK_WAIT_MAX_MS = 15_000
/** All a round's clock can have been stopped or given back; the database's CHECK allows no more. */
export const PAUSED_MAX_MS = 600_000
/**
 * Longest wait for the first question (ADR-0052): the server creates a timed round with its clock stopped, and it
 * starts when the player's app has the questions on screen, or after this long.
 */
export const START_WAIT_MAX_MS = 30_000

/** Easy + Medium + Hard. */
export const DAILY_TOTAL_MS = 540_000
export const durationFor = (difficulty: Difficulty | 'mixed'): number =>
  ROUND_DURATION_MS[difficulty]

/** `catchup`: a past Daily played late, for practice only (ADR-0029). It has a `dateKey`, like `daily`. */
export type RoundMode = 'daily' | 'catchup' | 'unlimited'
/** 'relaxed' has no deadline (accessibility variant) and is excluded from score stats. */
export type RoundTiming = 'timed' | 'relaxed'

export type AnswerResult = MatchResult | { kind: 'skipped' } | { kind: 'unanswered' }

export interface AnswerRecord {
  questionId: string
  input: string
  result: AnswerResult
  points: number
  /** Points a miss on Hard took from the score so far (ADR-0035). Absent when it took none. */
  lost?: number
  /** Milliseconds since the round started, clamped to the deadline. */
  atMs: number
  /** Times the player left this question without answering it. */
  skips: number
}

export interface RoundConfig {
  roundId: string
  mode: RoundMode
  /** Local date the round is bound to (ADR-0003). Required for daily and catchup. */
  dateKey?: string
  difficulty: Difficulty | 'mixed'
  timing: RoundTiming
  /** Defaults to `durationFor(difficulty)`; ignored for relaxed rounds. */
  durationMs?: number | null
  questions: readonly Question[]
}

export type QuestionStatus = 'unanswered' | 'skipped' | 'answered'

export interface QuestionSlot {
  status: QuestionStatus
  skips: number
  lastSkipAtMs: number | null
  /** Easy only: this question's second guess is used (ADR-0035). */
  retried?: boolean
  /** Non-null exactly when status is 'answered'. */
  record: AnswerRecord | null
}

/** `busted`: a miss that ended a Hard round at 0. Only rounds played before ADR-0035 have it. */
export type EndReason = 'completed' | 'expired' | 'ended' | 'busted'

export interface RoundState {
  phase: 'intro' | 'playing' | 'finished'
  config: RoundConfig
  startedAt: number | null
  /** Null for relaxed rounds and before START. Includes finished rests: startedAt + duration + pausedMs. */
  endsAt: number | null
  /** Start of the running rest after an answer (ADR-0010 §3a), or null. */
  pausedAt: number | null
  /** Rest credited so far: at most START_WAIT_MAX_MS before the first question and REST_MAX_MS per answer. */
  pausedMs: number
  finishedAt: number | null
  endReason: EndReason | null
  /** Index = question position. */
  slots: readonly QuestionSlot[]
  /** While playing, an answered `current` means its miss is held open for a second guess (ADR-0020). */
  current: number
  /** Belongs to `current` only. */
  draft: string
  /** The round's one help, once used. */
  help: RoundHelp | null
  /** The answer revealed, once used (ADR-0055). Undefined when the server can't reveal one. */
  reveal?: RoundReveal | null
}

export type RoundAction =
  | { type: 'START'; now: number }
  | { type: 'SUBMIT'; text: string; now: number }
  | { type: 'SKIP'; now: number }
  | { type: 'GOTO'; index: number; now: number }
  | { type: 'FINISH'; now: number }
  /** Uses a help on the current question (ADR-0020, ADR-0055). */
  | { type: 'HELP'; kind: 'time' | 'clue' | 'reveal'; now: number }
  /** Takes the second guess a held miss offers. CONTINUE declines it. */
  | { type: 'RETRY'; now: number }
  /** Ends the rest after an answer (ADR-0010 §3a). Any other timed action ends it too. */
  | { type: 'CONTINUE'; now: number }
  | { type: 'EXPIRE'; now: number; draft?: string }
  | { type: 'SET_DRAFT'; text: string }

export interface RoundSnapshot {
  roundId: string
  mode: RoundMode
  dateKey?: string
  difficulty: Difficulty | 'mixed'
  timing: RoundTiming
  durationMs: number | null
  questionIds: string[]
  startedAt: number
  endsAt: number | null
  pausedAt: number | null
  pausedMs: number
  slots: QuestionSlot[]
  current: number
  draft: string
  help: RoundHelp | null
  reveal?: RoundReveal | null
}

export interface RoundResult {
  roundId: string
  mode: RoundMode
  dateKey?: string
  difficulty: Difficulty | 'mixed'
  timing: RoundTiming
  durationMs: number | null
  startedAt: number
  finishedAt: number
  /** Rest after answers (ADR-0010 §3a), excluded from time used. Absent in results stored before it: 0. */
  pausedMs?: number
  endReason: EndReason
  score: number
  maxScore: number
  questionIds: string[]
  /** One record per question, in question order. */
  records: AnswerRecord[]
}

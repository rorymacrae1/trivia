import type { MatchResult } from '../matching/matchAnswer'
import type { Difficulty, Question } from '../question'

export const ROUND_DURATION_MS = 60_000
export const QUESTIONS_PER_ROUND = 6

export type RoundMode = 'daily' | 'unlimited'
/** 'relaxed' has no deadline (accessibility variant) and is excluded from score stats. */
export type RoundTiming = 'timed' | 'relaxed'

export type AnswerResult = MatchResult | { kind: 'skipped' } | { kind: 'unanswered' }

export interface AnswerRecord {
  questionId: string
  input: string
  result: AnswerResult
  points: number
  /** Milliseconds since the round started, clamped to the deadline. */
  atMs: number
}

export interface RoundConfig {
  roundId: string
  mode: RoundMode
  /** Local date the round is bound to (ADR-0003). Required for daily. */
  dateKey?: string
  difficulty: Difficulty | 'mixed'
  timing: RoundTiming
  durationMs?: number
  questions: readonly Question[]
}

export interface RoundState {
  phase: 'intro' | 'playing' | 'finished'
  config: RoundConfig
  startedAt: number | null
  /** Null for relaxed rounds and before START. */
  endsAt: number | null
  finishedAt: number | null
  endReason: 'completed' | 'expired' | null
  /** Current question index equals records.length while playing. */
  records: readonly AnswerRecord[]
  draft: string
}

export type RoundAction =
  | { type: 'START'; now: number }
  | { type: 'SUBMIT'; text: string; now: number }
  | { type: 'SKIP'; now: number }
  | { type: 'EXPIRE'; now: number; draft?: string }
  | { type: 'SET_DRAFT'; text: string }

export interface RoundSnapshot {
  roundId: string
  mode: RoundMode
  dateKey?: string
  difficulty: Difficulty | 'mixed'
  timing: RoundTiming
  questionIds: string[]
  startedAt: number
  endsAt: number | null
  records: AnswerRecord[]
  draft: string
}

export interface RoundResult {
  roundId: string
  mode: RoundMode
  dateKey?: string
  difficulty: Difficulty | 'mixed'
  timing: RoundTiming
  startedAt: number
  finishedAt: number
  endReason: 'completed' | 'expired'
  score: number
  maxScore: number
  questionIds: string[]
  records: AnswerRecord[]
}

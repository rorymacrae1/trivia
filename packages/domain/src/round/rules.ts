import type { Difficulty, Question } from '../question'
import type { AnswerResult, RoundConfig } from './types'

// What makes Easy, Medium and Hard different games (ADR-0020). Mixed rounds play without any of it.

/** `retry`: a second guess after a miss. `time`: extra seconds. `clue`: the first letter of the #5 answer. */
export type HelpKind = 'retry' | 'time' | 'clue'

/** The one help a round has used. */
export interface RoundHelp {
  kind: HelpKind
  /** The question it was used on. */
  position: number
  /** `clue` only: the first letter. Empty while the server hasn't sent it yet. */
  clue?: string
}

/** What the `time` help adds to the clock (estimate). */
export const EXTRA_TIME_MS = 30_000
/** The answer the `clue` help hints at. */
export const CLUE_RANK = 5

/**
 * Times a question may answer with a suggestion instead of a score (ADR-0033). Any more, and typing half-answers
 * would be a free way to find out what is on the list.
 */
export const SUGGESTIONS_PER_QUESTION = 2

const HELPS: Record<Difficulty | 'mixed', readonly HelpKind[]> = {
  easy: ['retry', 'time', 'clue'],
  medium: ['retry'],
  hard: [],
  mixed: [],
}

/** Helps a round can choose from. It gets one of them, once. */
export function helpsFor(config: Pick<RoundConfig, 'difficulty' | 'timing'>): readonly HelpKind[] {
  const helps = HELPS[config.difficulty]
  return config.timing === 'relaxed' ? helps.filter((h) => h !== 'time') : helps
}

/** Hard: a miss halves the points won so far (ADR-0035). Skipping is safe. */
export const missHalves = (config: Pick<RoundConfig, 'difficulty'>): boolean =>
  config.difficulty === 'hard'

/** Submitted and scored nothing. */
export const isMiss = (result: AnswerResult): boolean =>
  result.kind === 'extra' || result.kind === 'none' || result.kind === 'ambiguous'

/** An answer that fits several entries isn't wrong, only vague, so it scores 0 without costing points on Hard. */
export const isWrong = (result: AnswerResult): boolean =>
  result.kind === 'extra' || result.kind === 'none'

/** What a miss on Hard takes from `score`: half, the odd point staying with the player. */
export const halfLost = (score: number): number => Math.floor(score / 2)

/** The clue for an answer: its first letter or digit, ignoring a leading "The". */
export function firstLetterOf(canonical: string): string {
  return (/[\p{L}\p{N}]/u.exec(canonical.replace(/^the\s+/i, ''))?.[0] ?? '').toUpperCase()
}

export function clueFor(question: Pick<Question, 'answers'>): string {
  return firstLetterOf(question.answers.find((a) => a.rank === CLUE_RANK)?.canonical ?? '')
}

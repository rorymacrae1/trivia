import { fnv1a } from '../clock'
import type { Difficulty, Question } from '../question'
import type { AnswerResult, QuestionSlot, RoundConfig } from './types'

// What makes Easy, Medium and Hard different games (ADR-0020). Mixed rounds play without any of it.

/**
 * `retry`: a second guess after a miss. `time`: extra seconds. `clue`: the first letter of the #5 answer, which the
 * reveal replaced (ADR-0055): only an app opened before that still asks for it.
 */
export type HelpKind = 'retry' | 'time' | 'clue'

/** The one help a round has used. */
export interface RoundHelp {
  kind: HelpKind
  /** The question it was used on. */
  position: number
  /** `clue` only: the first letter. Empty while the server hasn't sent it yet. */
  clue?: string
}

/** The answer a round has had revealed (ADR-0055). It scores nothing: the player has to name another. */
export interface RoundReveal {
  /** The question it was used on. */
  position: number
  /** Missing while the server hasn't sent it yet. */
  answer?: { rank: number; canonical: string }
}

/** The reveal shows one of the answers from #1 to this rank. */
export const REVEAL_MAX_RANK = 5
const REVEAL_SALT = 't10-reveal-v1'

/** Which answer a question reveals: always the same one, so a Daily is the same for everybody. */
export const revealRankOf = (questionId: string): number =>
  1 + (fnv1a(`${REVEAL_SALT}:${questionId}`) % REVEAL_MAX_RANK)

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
  easy: ['time', 'clue'],
  medium: ['retry'],
  hard: [],
  mixed: [],
}

/** Helps a round can choose from. It gets one of them, once. */
export function helpsFor(config: Pick<RoundConfig, 'difficulty' | 'timing'>): readonly HelpKind[] {
  const helps = HELPS[config.difficulty]
  return config.timing === 'relaxed' ? helps.filter((h) => h !== 'time') : helps
}

/**
 * Whether a round can still have an answer revealed (ADR-0055). On Easy it is the other choice for the round's one
 * help; Medium has it beside its second guess.
 */
export function mayReveal(state: {
  config: Pick<RoundConfig, 'difficulty'>
  help: RoundHelp | null
  reveal?: RoundReveal | null
}): boolean {
  // Undefined: the server predates the reveal.
  if (state.reveal !== null) return false
  const { difficulty } = state.config
  return difficulty === 'medium' || (difficulty === 'easy' && state.help === null)
}

/** Second guesses after a miss (ADR-0035): one on every question, or one for the whole round, which is its help. */
export function retriesFor(config: Pick<RoundConfig, 'difficulty'>): 'question' | 'round' | null {
  if (config.difficulty === 'easy') return 'question'
  return HELPS[config.difficulty].includes('retry') ? 'round' : null
}

/** Whether a miss on `slot` can be guessed again. */
export function mayRetry(
  state: { config: Pick<RoundConfig, 'difficulty'>; help: RoundHelp | null },
  slot: Pick<QuestionSlot, 'retried'>,
): boolean {
  const retries = retriesFor(state.config)
  return retries === 'question' ? !slot.retried : retries === 'round' && state.help === null
}

/** Hard: a miss sets the score back to 0 and the round goes on (ADR-0035). Skipping is safe. */
export const missResets = (config: Pick<RoundConfig, 'difficulty'>): boolean =>
  config.difficulty === 'hard'

/** Submitted and scored nothing. */
export const isMiss = (result: AnswerResult): boolean =>
  result.kind === 'extra' || result.kind === 'none' || result.kind === 'ambiguous'

/** An answer that fits several entries isn't wrong, only vague, so it scores 0 without costing points on Hard. */
export const isWrong = (result: AnswerResult): boolean =>
  result.kind === 'extra' || result.kind === 'none'

/** The clue for an answer: its first letter or digit, ignoring a leading "The". */
export function firstLetterOf(canonical: string): string {
  return (/[\p{L}\p{N}]/u.exec(canonical.replace(/^the\s+/i, ''))?.[0] ?? '').toUpperCase()
}

export function clueFor(question: Pick<Question, 'answers'>): string {
  return firstLetterOf(question.answers.find((a) => a.rank === CLUE_RANK)?.canonical ?? '')
}

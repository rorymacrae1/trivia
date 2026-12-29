import type { Difficulty } from './question'

type RoundDifficulty = Difficulty | 'mixed'

const NAMES = ['On the board', 'Decent score', 'Good score', 'Great score', 'Brilliant score']

/**
 * The scores from which a round is decent, good, great and brilliant. Set from the real rounds finished by 29 December
 * 2026: "good" is about the middle score, "great" about the best third and "brilliant" about the best tenth. Hard uses
 * the rounds since a miss stopped wiping the score (ADR-0035). There were few rounds, so check them again once there
 * are a few hundred at each level.
 */
const FROM: Record<RoundDifficulty, readonly [number, number, number, number]> = {
  easy: [10, 20, 25, 33],
  medium: [4, 10, 17, 25],
  hard: [2, 5, 9, 18],
  mixed: [6, 14, 18, 25],
}

/** Beating fewer than half isn't encouraging, so the verdict stands alone. */
const WORTH_SAYING_PERCENT = 50

const band = (difficulty: RoundDifficulty, score: number) =>
  FROM[difficulty].filter((from) => score >= from).length

export function isTopVerdict(difficulty: RoundDifficulty, score: number): boolean {
  return band(difficulty, score) === NAMES.length - 1
}

export interface VerdictInput {
  difficulty: RoundDifficulty
  score: number
  /** ADR-0017: null or left out when it isn't known, or too few have played. */
  beatPercent?: number | null
  isToday?: boolean
}

/** "Great score, better than 70% of players today." How well a round went, instead of the maximum it fell short of. */
export function roundVerdict({ difficulty, score, beatPercent, isToday }: VerdictInput): string {
  if (score === 0) return 'A clean sheet. Next round is yours.'
  const name = NAMES[band(difficulty, score)] ?? ''
  if (typeof beatPercent !== 'number' || beatPercent < WORTH_SAYING_PERCENT) return `${name}.`
  return `${name}, better than ${beatPercent}% of players ${isToday ? 'today' : 'that day'}.`
}

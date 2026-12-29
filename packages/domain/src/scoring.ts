import type { AnswerResult } from './round/types'

/** Position N scores N points for 1..10; everything else scores 0. */
export function pointsForRank(rank: number): number {
  return Number.isInteger(rank) && rank >= 1 && rank <= 10 ? rank : 0
}

export function pointsForResult(result: AnswerResult): number {
  return result.kind === 'ranked' ? pointsForRank(result.rank) : 0
}

/** "1 point", "25 points". Scores are shown without the maximum: next to 60, a good score looks like a poor one. */
export const formatPoints = (n: number): string => `${n} ${n === 1 ? 'point' : 'points'}`

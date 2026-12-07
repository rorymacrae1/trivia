import type { AnswerResult } from './round/types'

/** Position N scores N points for 1..10; everything else scores 0. */
export function pointsForRank(rank: number): number {
  return Number.isInteger(rank) && rank >= 1 && rank <= 10 ? rank : 0
}

export function pointsForResult(result: AnswerResult): number {
  return result.kind === 'ranked' ? pointsForRank(result.rank) : 0
}

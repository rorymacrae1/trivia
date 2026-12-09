import { timeUsedMs } from '../stats/stats'
import type { RoundResult } from './types'

export interface RoundBreakdown {
  /** Scored at least 1 point. */
  correct: number
  /** Submitted, scored 0 (outside the Top 10, none, ambiguous). */
  incorrect: number
  /** Skipped, or never answered by the time the round finished. */
  skipped: number
  /** Timed: capped at the deadline. Relaxed: wall-clock time from start to finish. */
  elapsedMs: number
  untimed: boolean
}

export function roundBreakdown(r: RoundResult): RoundBreakdown {
  let correct = 0
  let incorrect = 0
  let skipped = 0
  for (const rec of r.records) {
    if (rec.points > 0) correct++
    else if (rec.result.kind === 'skipped' || rec.result.kind === 'unanswered') skipped++
    else incorrect++
  }
  const untimed = r.timing === 'relaxed'
  const elapsedMs = timeUsedMs(r) ?? Math.max(0, r.finishedAt - r.startedAt)
  return { correct, incorrect, skipped, elapsedMs, untimed }
}

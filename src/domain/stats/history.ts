import { dailyKeyFromInstant } from '../dateKey'
import type { RoundResult } from '../round/types'

export interface HistoryEntry {
  result: RoundResult
  /** Europe/London date the round was played (ADR-0007). */
  dateKey: string
  /** True when the results route would show this exact round (it shows the latest per round id). */
  hasResultsPage: boolean
}

const sameRound = (a: RoundResult, b: RoundResult) =>
  a.roundId === b.roundId && a.startedAt === b.startedAt

/** Finished rounds from history plus Daily progress, newest first. */
export function buildRoundHistory(
  history: readonly RoundResult[],
  daily: Readonly<Record<string, Partial<Record<string, RoundResult>>>>,
): HistoryEntry[] {
  const extra = Object.values(daily)
    .flatMap((day) => Object.values(day))
    .filter((r): r is RoundResult => r !== undefined && !history.some((h) => sameRound(h, r)))
  return [...history, ...extra]
    .map((result) => ({
      result,
      dateKey: result.dateKey ?? dailyKeyFromInstant(result.finishedAt),
      hasResultsPage: history.findLast((h) => h.roundId === result.roundId) === result,
    }))
    .sort((a, b) => b.result.finishedAt - a.result.finishedAt)
}

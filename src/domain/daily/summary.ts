import { DIFFICULTIES, type Difficulty } from '../question'
import type { RoundResult } from '../round/types'

export const DAILY_MAX_SCORE = 180

export interface DailyRoundSummary {
  difficulty: Difficulty
  /** Null means not played, which is different from a played round that scored 0. */
  result: RoundResult | null
}

export interface DailySummaryData {
  rounds: DailyRoundSummary[]
  /** Played rounds only. */
  total: number
  played: number
}

export function summarizeDaily(done: Partial<Record<Difficulty, RoundResult>>): DailySummaryData {
  const rounds = DIFFICULTIES.map((difficulty) => ({
    difficulty,
    result: done[difficulty] ?? null,
  }))
  const played = rounds.filter((r) => r.result).length
  const total = rounds.reduce((sum, r) => sum + (r.result?.score ?? 0), 0)
  return { rounds, total, played }
}

/** "84 / 180 · 2 of 3 played" */
export function formatDailyTotal(total: number, played: number): string {
  return `${total} / ${DAILY_MAX_SCORE} · ${played} of ${DIFFICULTIES.length} played`
}

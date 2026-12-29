import { DIFFICULTIES, type Difficulty } from '../question'

export const DAILY_MAX_SCORE = 180

/** What a Daily summary needs of a round: a full RoundResult fits, and so does a server summary. */
export interface ScoredRound {
  score: number
  maxScore: number
  /** One per question, in order: what it won, or what a miss on Hard cost (ADR-0035). */
  records: readonly { points: number; lost?: number }[]
}

export interface DailyRoundSummary {
  difficulty: Difficulty
  /** Null means not played, which is different from a played round that scored 0. */
  result: ScoredRound | null
}

export interface DailySummaryData {
  rounds: DailyRoundSummary[]
  /** Played rounds only. */
  total: number
  played: number
}

export function summarizeDaily(done: Partial<Record<Difficulty, ScoredRound>>): DailySummaryData {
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

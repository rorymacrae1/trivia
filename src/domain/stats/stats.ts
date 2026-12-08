import { addDays, daysBetween, isDateKey } from '../dateKey'
import { DIFFICULTIES, type Difficulty } from '../question'
import type { RoundResult } from '../round/types'

export interface DifficultyStats {
  rounds: number
  averageScore: number
  bestScore: number
}

export interface CategoryStats {
  questions: number
  /** Answers that landed in the top 10. */
  scored: number
  points: number
  averagePoints: number
}

export interface DailyStats {
  daysPlayed: number
  currentStreak: number
  longestStreak: number
  playedToday: boolean
  lastPlayedOn: string | null
}

export interface Stats {
  rounds: number
  /** Relaxed rounds count towards `rounds` but not towards score aggregates. */
  relaxedRounds: number
  totalScore: number
  averageScore: number
  bestScore: number
  byDifficulty: Record<Difficulty, DifficultyStats>
  byCategory: Record<string, CategoryStats>
  daily: DailyStats
}

const ratio = (a: number, b: number) => (b === 0 ? 0 : a / b)

export function playedDaysFromHistory(history: readonly RoundResult[]): string[] {
  return history.flatMap((r) => (r.mode === 'daily' && r.dateKey ? [r.dateKey] : []))
}

/** `source` is either round history or the date keys of the daily progress map. */
export function computeDailyStats(
  source: readonly RoundResult[] | Iterable<string>,
  today: string,
): DailyStats {
  const keys = [...source].flatMap((s) =>
    typeof s === 'string' ? [s] : playedDaysFromHistory([s]),
  )
  const days = [...new Set(keys.filter(isDateKey))].sort()
  const played = new Set(days)

  let longest = 0
  let run = 0
  let prev: string | null = null
  for (const day of days) {
    run = prev !== null && daysBetween(prev, day) === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = day
  }

  // A streak stays alive until the end of the day after the last play.
  const yesterday = addDays(today, -1)
  const anchor = played.has(today) ? today : played.has(yesterday) ? yesterday : null
  let current = 0
  for (let d = anchor; d !== null && played.has(d); d = addDays(d, -1)) current++

  return {
    daysPlayed: days.length,
    currentStreak: current,
    longestStreak: longest,
    playedToday: played.has(today),
    lastPlayedOn: days.at(-1) ?? null,
  }
}

/** Derived from history only (ADR-0004). `categoryOf` resolves a question id to its category. */
export function computeStats(
  history: readonly RoundResult[],
  today: string,
  categoryOf: (questionId: string) => string | undefined = () => undefined,
  playedDays?: Iterable<string>,
): Stats {
  const timed = history.filter((r) => r.timing === 'timed')
  const total = timed.reduce((s, r) => s + r.score, 0)

  const byDifficulty = {} as Record<Difficulty, DifficultyStats>
  for (const d of DIFFICULTIES) {
    const rs = timed.filter((r) => r.difficulty === d)
    byDifficulty[d] = {
      rounds: rs.length,
      averageScore: ratio(
        rs.reduce((s, r) => s + r.score, 0),
        rs.length,
      ),
      bestScore: Math.max(0, ...rs.map((r) => r.score)),
    }
  }

  const byCategory: Record<string, CategoryStats> = {}
  for (const r of timed) {
    for (const rec of r.records) {
      const id = categoryOf(rec.questionId)
      if (!id || rec.result.kind === 'unanswered') continue
      const c = (byCategory[id] ??= { questions: 0, scored: 0, points: 0, averagePoints: 0 })
      c.questions++
      c.points += rec.points
      if (rec.points > 0) c.scored++
    }
  }
  for (const c of Object.values(byCategory)) c.averagePoints = ratio(c.points, c.questions)

  return {
    rounds: history.length,
    relaxedRounds: history.length - timed.length,
    totalScore: total,
    averageScore: ratio(total, timed.length),
    bestScore: Math.max(0, ...timed.map((r) => r.score)),
    byDifficulty,
    byCategory,
    daily: computeDailyStats(playedDays ?? history, today),
  }
}

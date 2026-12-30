import { sql, type SQL } from 'drizzle-orm'
import { dailyProgress } from '../progress'

/** Every view of a league can be ranked by all points or by one difficulty's (ADR-0019 §7, ADR-0046). */
export const LEVELS = ['easy', 'medium', 'hard'] as const
export type Level = (typeof LEVELS)[number]

const SCORE = {
  overall: dailyProgress.totalScore,
  easy: dailyProgress.easyScore,
  medium: dailyProgress.mediumScore,
  hard: dailyProgress.hardScore,
} as const

/** The same thing worked out for each difficulty. */
export const perLevel = <T>(of: (level: Level) => T): Record<Level, T> => ({
  easy: of('easy'),
  medium: of('medium'),
  hard: of('hard'),
})

/**
 * Sums over the Dailies a query joined, of those `when` allows. A day counts for a difficulty only when it was played.
 * `last` is when the row last changed, which any difficulty does, so for a single one it is only roughly when it ended.
 */
const sums = (of: Level | 'overall', when: SQL) => {
  const score = SCORE[of]
  const counted = sql`filter (where ${when} and ${score} is not null)`
  return {
    points: sql<number>`coalesce(sum(${score}) ${counted}, 0)::int`,
    best: sql<number>`coalesce(max(${score}) ${counted}, 0)::int`,
    days: sql<number>`(count(${score}) ${counted})::int`,
    last: sql<
      number | null
    >`(extract(epoch from max(${dailyProgress.updatedAt}) ${counted}) * 1000)::float8`,
  }
}

/** Columns for `rankBoard` and `rankLeague`: the week's points. */
export function weekColumns(of: Level | 'overall', inWeek: SQL = sql`true`) {
  const week = sums(of, inWeek)
  return {
    points: week.points,
    bestDay: week.best,
    weekDays: week.days,
    lastFinishedAt: week.last,
  }
}

/** Columns for `rankRecords`: today, and every Daily joined. */
export function recordColumns(of: Level | 'overall', today: string) {
  const day = sums(of, sql`${dailyProgress.dailyDate} = ${today}::date`)
  const all = sums(of, sql`true`)
  return {
    todayPoints: day.points,
    todayFinishedAt: day.last,
    totalPoints: all.points,
    daysPlayed: all.days,
  }
}

import { addDays, daysBetween, isDateKey } from '../dateKey'

/** A player's stored streak (ADR-0010 §6, ADR-0011 `player_streak`). Dates are Europe/London keys. */
export interface StreakRecord {
  /** Length of the run that ends on the latest played date. */
  currentLength: number
  currentEndDate: string | null
  longestLength: number
  longestEndDate: string | null
}

export const NO_STREAK: StreakRecord = {
  currentLength: 0,
  currentEndDate: null,
  longestLength: 0,
  longestEndDate: null,
}

/**
 * Full, order-independent recompute from the London dates with a finished live Daily round (ADR-0010 §6).
 * The order rounds finish in never matters: a late finish that fills a gap joins the runs either side of it.
 * The first-ending run wins a tie for the longest.
 */
export function computeStreakRecord(playedDates: Iterable<string>): StreakRecord {
  const days = [...new Set([...playedDates].filter(isDateKey))].sort()
  if (days.length === 0) return NO_STREAK
  let longest = { length: 0, end: '' }
  let run = 0
  let prev: string | null = null
  for (const day of days) {
    run = prev !== null && daysBetween(prev, day) === 1 ? run + 1 : 1
    if (run > longest.length) longest = { length: run, end: day }
    prev = day
  }
  return {
    currentLength: run,
    currentEndDate: prev,
    longestLength: longest.length,
    longestEndDate: longest.end,
  }
}

/** Streak shown on `today`: alive until the end of the day after the last play (as `computeDailyStats`). */
export function displayedStreak(record: StreakRecord, today: string): number {
  if (record.currentEndDate === null) return 0
  return record.currentEndDate >= addDays(today, -1) ? record.currentLength : 0
}

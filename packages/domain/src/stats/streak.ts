import { addDays, daysBetween, isDateKey } from '../dateKey'

/** A player's stored streak (ADR-0010 §6, ADR-0011 `player_streak`). Dates are Europe/London keys. */
export interface StreakRecord {
  /** Days played in the run that ends on the latest played date. A covered day isn't counted (ADR-0044). */
  currentLength: number
  currentEndDate: string | null
  /** The last missed day that run carried over; null when it has none. */
  currentRestDate: string | null
  longestLength: number
  longestEndDate: string | null
}

export const NO_STREAK: StreakRecord = {
  currentLength: 0,
  currentEndDate: null,
  currentRestDate: null,
  longestLength: 0,
  longestEndDate: null,
}

/** One missed day is covered, at most once in this many days. Two in a row always end a streak (ADR-0044). */
export const REST_EVERY_DAYS = 7

/** The missed day between two plays, if the streak carries over it; null if there is none or it doesn't. */
function coveredBetween(played: string, next: string, lastRest: string | null): string | null {
  if (daysBetween(played, next) !== 2) return null
  const missed = addDays(played, 1)
  return lastRest === null || daysBetween(lastRest, missed) >= REST_EVERY_DAYS ? missed : null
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
  let rest: string | null = null
  for (const day of days) {
    const covered: string | null = prev === null ? null : coveredBetween(prev, day, rest)
    const carriesOn: boolean = covered !== null || (prev !== null && daysBetween(prev, day) === 1)
    run = carriesOn ? run + 1 : 1
    rest = carriesOn ? (covered ?? rest) : null
    if (run > longest.length) longest = { length: run, end: day }
    prev = day
  }
  return {
    currentLength: run,
    currentEndDate: prev,
    currentRestDate: rest,
    longestLength: longest.length,
    longestEndDate: longest.end,
  }
}

/** Yesterday was missed, and the streak carries over it (or will, once today's Daily is played). */
export function restedYesterday(record: StreakRecord, today: string): boolean {
  const { currentEndDate: end, currentRestDate: rest } = record
  if (end === null) return false
  return rest === addDays(today, -1) || coveredBetween(end, today, rest) !== null
}

/** Streak shown on `today`: alive for as long as playing today would carry it on. */
export function displayedStreak(record: StreakRecord, today: string): number {
  if (record.currentEndDate === null) return 0
  const alive = record.currentEndDate >= addDays(today, -1) || restedYesterday(record, today)
  return alive ? record.currentLength : 0
}

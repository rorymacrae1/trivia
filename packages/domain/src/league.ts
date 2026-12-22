import { addDays, daysBetween, nextDailyResetAt } from './dateKey'

/**
 * Weekly leagues (ADR-0019). A week runs Monday to Sunday in London dates and is named by its Monday. Points are the
 * Daily scores of that week, so everyone in a league answered the same questions with the same number of attempts.
 */

/** Lowest first. */
export const LEAGUE_TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond'] as const
export type LeagueTier = (typeof LEAGUE_TIERS)[number]

/** Players per league. */
export const LEAGUE_SIZE = 30
/** Smaller leagues than this move nobody: first of two is not a promotion. */
export const LEAGUE_MIN_SIZE = 3
/** Of a full league, how many go up and down. Smaller leagues scale down. */
const PROMOTED_OF_FULL = 7
const RELEGATED_OF_FULL = 5
/** Any Monday. */
const A_MONDAY = '1970-01-05'

export type LeagueOutcome = 'promoted' | 'stayed' | 'relegated'

/** The Monday of the London week a date key falls in. */
export function leagueWeekOf(dateKey: string): string {
  const offset = daysBetween(A_MONDAY, dateKey) % 7
  return addDays(dateKey, -((offset + 7) % 7))
}

/** The last date (Sunday) of the week. */
export const leagueWeekLastDate = (week: string): string => addDays(week, 6)

/** Epoch ms of the London midnight that ends the week. */
export function leagueWeekEndsAt(week: string): number {
  // Noon UTC is on the same London date all year.
  return nextDailyResetAt(Date.parse(`${leagueWeekLastDate(week)}T12:00:00Z`))
}

/** How many places at the top go up and at the bottom go down. */
export function leagueZones(
  size: number,
  tier: LeagueTier,
): { promoted: number; relegated: number } {
  if (size < LEAGUE_MIN_SIZE) return { promoted: 0, relegated: 0 }
  const promoted = Math.max(1, Math.floor((size * PROMOTED_OF_FULL) / LEAGUE_SIZE))
  const relegated = Math.floor((size * RELEGATED_OF_FULL) / LEAGUE_SIZE)
  return {
    promoted: tier === LEAGUE_TIERS[LEAGUE_TIERS.length - 1] ? 0 : promoted,
    relegated: tier === LEAGUE_TIERS[0] ? 0 : relegated,
  }
}

export interface LeagueEntry {
  id: string
  points: number
  /** Best single Daily total (0–180) of the week. */
  bestDay: number
  /** When the last counted Daily round finished, epoch ms; null when none has. */
  lastFinishedAt: number | null
}

export type RankedLeagueEntry<T extends LeagueEntry> = T & { rank: number; outcome: LeagueOutcome }

/** Points, then the best single day, then who finished their last round first, then id: never a shared place. */
const byStanding = (a: LeagueEntry, b: LeagueEntry): number => {
  const at = (e: LeagueEntry) => e.lastFinishedAt ?? Number.MAX_SAFE_INTEGER
  return (
    b.points - a.points ||
    b.bestDay - a.bestDay ||
    at(a) - at(b) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

/**
 * One difficulty's board within a league (ADR-0019 §7): the same order as the league, over that difficulty's
 * points. For looking at only: it moves nobody.
 */
export function rankBoard<T extends LeagueEntry>(entries: readonly T[]): (T & { rank: number })[] {
  return [...entries].sort(byStanding).map((entry, i) => ({ ...entry, rank: i + 1 }))
}

/**
 * Orders a league: points, then the best single day, then who finished their last round first, then id, so a
 * place is never shared and never changes between reads. Nobody is promoted on 0 points. A `held` player keeps the
 * place but doesn't move, and the next player moves in their stead (ADR-0024 §3).
 */
export function rankLeague<T extends LeagueEntry>(
  entries: readonly T[],
  tier: LeagueTier,
  held: ReadonlySet<string> = new Set(),
): RankedLeagueEntry<T>[] {
  const moving = entries.filter((e) => !held.has(e.id)).length
  const { promoted, relegated } = leagueZones(entries.length, tier)
  let place = 0
  return [...entries].sort(byStanding).map((entry, i) => {
    if (held.has(entry.id)) return { ...entry, rank: i + 1, outcome: 'stayed' }
    const p = place++
    const outcome: LeagueOutcome =
      p < promoted && entry.points > 0
        ? 'promoted'
        : p >= moving - relegated
          ? 'relegated'
          : 'stayed'
    return { ...entry, rank: i + 1, outcome }
  })
}

/** The tier after a week. Stops at both ends. */
export function nextLeagueTier(tier: LeagueTier, outcome: LeagueOutcome): LeagueTier {
  const step = outcome === 'promoted' ? 1 : outcome === 'relegated' ? -1 : 0
  return LEAGUE_TIERS[LEAGUE_TIERS.indexOf(tier) + step] ?? tier
}

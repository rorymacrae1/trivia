import { addDays, daysBetween, nextDailyResetAt } from './dateKey'

/**
 * Leagues (ADR-0019). A season is a week, Monday to Sunday in London dates, and is named by its Monday (ADR-0046).
 * Points are the Daily scores of that week, so everyone in a league answered the same questions with the same number
 * of attempts.
 */

/** Lowest first. */
export const LEAGUE_TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond'] as const
export type LeagueTier = (typeof LEAGUE_TIERS)[number]

/** Players per league (ADR-0049). */
export const LEAGUE_SIZE = 100
/** This many playing in a week fill every league once, so the ones above Bronze can open (ADR-0049). */
export const PLAYERS_TO_OPEN_TIERS = LEAGUE_SIZE * LEAGUE_TIERS.length
/** Smaller leagues than this move nobody: first of two is not a promotion. */
export const LEAGUE_MIN_SIZE = 3
/** Of every 30 players, how many go up and down. */
const PER = 30
const PROMOTED = 7
const RELEGATED = 5

export type LeagueOutcome = 'promoted' | 'stayed' | 'relegated'

/** The one season that ran by the month (ADR-0037), cut short the day before weeks began (ADR-0046). */
export const MONTH_SEASON = { firstDate: '2026-12-01', lastDate: '2026-12-27' } as const

const A_MONDAY = '2026-12-28'

/** The season a London date key falls in, named by its first day: a Monday. */
export function leagueSeasonOf(dateKey: string): string {
  if (dateKey >= MONTH_SEASON.firstDate && dateKey <= MONTH_SEASON.lastDate)
    return MONTH_SEASON.firstDate
  const sinceMonday = daysBetween(A_MONDAY, dateKey) % 7
  return addDays(dateKey, -(sinceMonday < 0 ? sinceMonday + 7 : sinceMonday))
}

export function leagueSeasonLastDate(season: string): string {
  return season === MONTH_SEASON.firstDate ? MONTH_SEASON.lastDate : addDays(season, 6)
}

/** Epoch ms of the London midnight that ends the season. */
export function leagueSeasonEndsAt(season: string): number {
  // Noon UTC is on the same London date all year.
  return nextDailyResetAt(Date.parse(`${leagueSeasonLastDate(season)}T12:00:00Z`))
}

/** How many places at the top go up and at the bottom go down. */
export function leagueZones(
  size: number,
  tier: LeagueTier,
): { promoted: number; relegated: number } {
  if (size < LEAGUE_MIN_SIZE) return { promoted: 0, relegated: 0 }
  const promoted = Math.max(1, Math.floor((size * PROMOTED) / PER))
  const relegated = Math.floor((size * RELEGATED) / PER)
  return {
    promoted: tier === LEAGUE_TIERS[LEAGUE_TIERS.length - 1] ? 0 : promoted,
    relegated: tier === LEAGUE_TIERS[0] ? 0 : relegated,
  }
}

export interface LeagueEntry {
  id: string
  points: number
  /** Best single Daily total (0–180) of the season. */
  bestDay: number
  /** When the last counted Daily round finished, epoch ms; null when none has. */
  lastFinishedAt: number | null
}

export const hasPlayed = (e: Pick<LeagueEntry, 'lastFinishedAt'>): boolean =>
  e.lastFinishedAt !== null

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

/** What a player has done in leagues beyond this season (ADR-0037). Points are Daily points since joining. */
export interface LeagueRecord {
  id: string
  todayPoints: number
  /** When today's last Daily round finished, epoch ms; null when none has. */
  todayFinishedAt: number | null
  totalPoints: number
  /** Dailies played since joining. */
  daysPlayed: number
}

export const LEAGUE_RECORD_VIEWS = ['today', 'allTime', 'average'] as const
export type LeagueRecordView = (typeof LEAGUE_RECORD_VIEWS)[number]

/** Points per day played, not per day passed: a day off doesn't lower it. */
const averageOf = (r: LeagueRecord) => (r.daysPlayed === 0 ? 0 : r.totalPoints / r.daysPlayed)

/** The number a view ranks by. The average keeps one decimal. */
export function leagueRecordValue(r: LeagueRecord, view: LeagueRecordView): number {
  switch (view) {
    case 'today':
      return r.todayPoints
    case 'allTime':
      return r.totalPoints
    case 'average':
      return Math.round(averageOf(r) * 10) / 10
  }
}

const NEVER = Number.MAX_SAFE_INTEGER
/** Each view's order, best first. Later entries only settle what the earlier ones leave level. */
const RECORD_ORDER: Record<LeagueRecordView, (a: LeagueRecord, b: LeagueRecord) => number> = {
  // Someone who played and scored 0 is ahead of someone who hasn't played.
  today: (a, b) =>
    b.todayPoints - a.todayPoints || (a.todayFinishedAt ?? NEVER) - (b.todayFinishedAt ?? NEVER),
  allTime: (a, b) => b.totalPoints - a.totalPoints || a.daysPlayed - b.daysPlayed,
  // By the number shown, so two players who look level are settled by days played.
  average: (a, b) =>
    leagueRecordValue(b, 'average') - leagueRecordValue(a, 'average') ||
    b.daysPlayed - a.daysPlayed,
}

/** One of the views that are for looking at only: they move nobody. No place is shared; the id settles the rest. */
export function rankRecords<T extends LeagueRecord>(
  records: readonly T[],
  view: LeagueRecordView,
): (T & { rank: number; value: number })[] {
  return [...records]
    .sort((a, b) => RECORD_ORDER[view](a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((r, i) => ({ ...r, rank: i + 1, value: leagueRecordValue(r, view) }))
}

/**
 * Orders a league: points, then the best single day, then who finished their last round first, then id, so a
 * place is never shared and never changes between reads. Nobody is promoted on 0 points. A `held` player keeps the
 * place but doesn't move, and the next player moves in their stead (ADR-0024 §3). Those who haven't played come last, stay
 * where they are and don't count towards the places that move (ADR-0050). With `moves` false nobody does: there is only
 * Bronze (ADR-0049).
 */
export function rankLeague<T extends LeagueEntry>(
  entries: readonly T[],
  tier: LeagueTier,
  held: ReadonlySet<string> = new Set(),
  moves = true,
): RankedLeagueEntry<T>[] {
  const playing = entries.filter(hasPlayed)
  const moving = playing.filter((e) => !held.has(e.id)).length
  const { promoted, relegated } = moves
    ? leagueZones(playing.length, tier)
    : { promoted: 0, relegated: 0 }
  let place = 0
  return [...entries].sort(byStanding).map((entry, i) => {
    if (held.has(entry.id) || !hasPlayed(entry)) return { ...entry, rank: i + 1, outcome: 'stayed' }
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

/** The tier after a season. Stops at both ends. */
export function nextLeagueTier(tier: LeagueTier, outcome: LeagueOutcome): LeagueTier {
  const step = outcome === 'promoted' ? 1 : outcome === 'relegated' ? -1 : 0
  return LEAGUE_TIERS[LEAGUE_TIERS.indexOf(tier) + step] ?? tier
}

/** The parts of a standing that `leagueTarget` reads. A `LeagueStanding` from the API fits. */
export interface TargetRow {
  rank: number
  username: string
  points: number
  you: boolean
  outcome: LeagueOutcome
}

/**
 * What the player needs this season, from the live standings: the next name to pass, the points to reach the
 * promotion places, or the cushion they hold there. Points only: a tie is then broken by best day, so "+1" is
 * always enough. Null when the player isn't in the table.
 */
export type LeagueTarget =
  | { kind: 'top'; lead: number }
  | { kind: 'promoting'; cushion: number }
  | { kind: 'climb'; pass: { name: string; points: number } | null; promotion: number | null }
  | { kind: 'escape'; pass: { name: string; points: number } | null; safety: number }

export function leagueTarget(rows: readonly TargetRow[]): LeagueTarget | null {
  const sorted = [...rows].sort((a, b) => a.rank - b.rank)
  const i = sorted.findIndex((r) => r.you)
  const me = sorted[i]
  if (!me) return null
  const gap = (r: TargetRow) => Math.max(1, r.points - me.points + 1)
  const above = sorted[i - 1]
  const pass = above ? { name: above.username, points: gap(above) } : null
  if (me.outcome === 'relegated') {
    // Not the last who stays: those who haven't played are below the drop zone, and stay.
    const safe = sorted[sorted.findIndex((r) => r.outcome === 'relegated') - 1]
    return { kind: 'escape', pass, safety: safe ? gap(safe) : 1 }
  }
  if (me.outcome === 'promoted') {
    if (!pass) {
      const next = sorted[i + 1]
      return { kind: 'top', lead: next ? me.points - next.points : me.points }
    }
    const firstOut = sorted.find((r) => r.outcome !== 'promoted')
    return { kind: 'promoting', cushion: firstOut ? me.points - firstOut.points : me.points }
  }
  const lastUp = sorted.filter((r) => r.outcome === 'promoted').at(-1)
  const next = sorted[i + 1]
  if (!pass && !lastUp && next) return { kind: 'top', lead: me.points - next.points }
  return { kind: 'climb', pass, promotion: lastUp ? gap(lastUp) : null }
}

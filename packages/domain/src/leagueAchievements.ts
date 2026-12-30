import type { AchievementId } from './achievements'
import { LEAGUE_MIN_SIZE, type LeagueOutcome, type LeagueTier } from './league'

/** One of a player's weeks in the main league, once it is final (ADR-0048 §7). */
export interface LeagueWeekResult {
  /** The first day of the season. */
  week: string
  /** When the result was final: on settling, or when a person cleared it. */
  finalAt: number
  /** The league it was played in. */
  tier: LeagueTier
  outcome: LeagueOutcome
  /** Held for a person to look at, or found not to count (ADR-0024 §3). */
  uncounted: boolean
}

/** First place, in a league big enough to move anyone, with points. A week held for review isn't won yet. */
export const isLeagueWin = (r: { rank: number; points: number; size: number }): boolean =>
  r.rank === 1 && r.points > 0 && r.size >= LEAGUE_MIN_SIZE

const RISES = 3

/**
 * What the league weeks have earned. `wins`: when each won week was final; they are kept when a player leaves the
 * leagues, and the weeks aren't.
 */
export function leagueAchievements(
  results: readonly LeagueWeekResult[],
  wins: readonly number[],
): Map<AchievementId, number> {
  const earned = new Map<AchievementId, number>()
  const earn = (id: AchievementId, at: number) => {
    if (!earned.has(id)) earned.set(id, at)
  }
  if (wins.length > 0) earn('league-legend', Math.min(...wins))
  let rises = 0
  let wentDown = false
  for (const r of results.toSorted((a, b) => (a.week < b.week ? -1 : 1))) {
    if (r.uncounted) {
      rises = 0
      continue
    }
    earn('the-challenger', r.finalAt)
    rises = r.outcome === 'promoted' ? rises + 1 : 0
    if (rises >= RISES) earn('rising-star', r.finalAt)
    if (r.outcome === 'relegated') wentDown = true
    if (r.outcome === 'promoted') {
      if (wentDown) earn('comeback', r.finalAt)
      if (r.tier === 'platinum') earn('tengle-champion', r.finalAt)
    }
  }
  return earned
}

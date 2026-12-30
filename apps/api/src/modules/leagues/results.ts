import { and, eq, isNotNull } from 'drizzle-orm'
import {
  LEAGUE_TIERS,
  type LeagueOutcome,
  type LeagueTier,
  type LeagueWeekResult,
} from '@t10/domain'
import type { Db } from '../../platform/db'
import { leagueGroup, leagueMember, leagueWin } from './tables'

/** A player's final weeks in the main league and the ones they won, for the achievement rules (ADR-0047 §7). */
export async function leagueResults(
  db: Db,
  playerId: string,
): Promise<{ weeks: LeagueWeekResult[]; wins: number[] }> {
  const rows = await db
    .select({
      week: leagueMember.weekStart,
      settledAt: leagueGroup.settledAt,
      reviewedAt: leagueMember.reviewedAt,
      tier: leagueGroup.tier,
      outcome: leagueMember.outcome,
      review: leagueMember.reviewStatus,
    })
    .from(leagueMember)
    .innerJoin(leagueGroup, eq(leagueGroup.id, leagueMember.groupId))
    .where(and(eq(leagueMember.playerId, playerId), isNotNull(leagueMember.outcome)))
  const wins = await db
    .select({ at: leagueWin.wonAt })
    .from(leagueWin)
    .where(eq(leagueWin.playerId, playerId))
  return {
    weeks: rows.flatMap((r) => {
      const at = r.reviewedAt ?? r.settledAt
      const tier = LEAGUE_TIERS.find((t) => t === r.tier) as LeagueTier
      return at === null
        ? []
        : [
            {
              week: r.week,
              finalAt: at.getTime(),
              tier,
              // The table's CHECK allows nothing else.
              outcome: r.outcome as LeagueOutcome,
              uncounted: r.review === 'held' || r.review === 'upheld',
            },
          ]
    }),
    wins: wins.map((w) => w.at.getTime()),
  }
}

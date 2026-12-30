import { and, eq, isNotNull, sql } from 'drizzle-orm'
import {
  LEAGUE_TIERS,
  MONTH_SEASON,
  type LeagueOutcome,
  type LeagueTier,
  type LeagueWeekResult,
} from '@t10/domain'
import type { Db } from '../../platform/db'
import { leagueGroup, leagueMember, leagueWin } from './tables'

/**
 * Whether the member finished a Daily that counted in the week of their place: being on the table takes only joining
 * (ADR-0050). For a query over league_member joined to other tables.
 */
export const playedThatWeek = sql`exists (
  select 1 from daily_progress d join league_player p on p.player_id = d.player_id
  where d.player_id = ${leagueMember.playerId}
    and d.daily_date between greatest(${leagueMember.weekStart}, p.joined_date) and
      case when ${leagueMember.weekStart} = ${MONTH_SEASON.firstDate}::date
        then ${MONTH_SEASON.lastDate}::date
        else ${leagueMember.weekStart} + 6 end)`

/** The weeks a player finished in the main league and the ones they won, for the achievement rules (ADR-0048 §7). */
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
    .where(
      and(eq(leagueMember.playerId, playerId), isNotNull(leagueMember.outcome), playedThatWeek),
    )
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

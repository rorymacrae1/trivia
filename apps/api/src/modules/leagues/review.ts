import { and, eq, sql } from 'drizzle-orm'
import {
  isLeagueWin,
  leagueSeasonLastDate,
  leagueZones,
  nextLeagueTier,
  reviewReasons,
  type LeagueReviewReason,
  type LeagueTier,
  type ReviewAnswer,
} from '@t10/domain'
import type { Db } from '../../platform/db'
import { leagueMember, leaguePlayer, leagueWin } from './tables'

type Reader = Pick<Db, 'execute'>

/** How far back a player's own form is read. */
const FORM_DAYS = 60

/**
 * The league's members whose week a person should look at before it counts, with why (ADR-0024 §3). Reads the same
 * Dailies as the standings: those of the week, from the day of joining.
 */
export async function reasonsToHold(
  db: Reader,
  groupId: string,
  week: string,
): Promise<Map<string, LeagueReviewReason[]>> {
  const played = await db.execute<{
    player_id: string
    total: number
    rounds: (ReviewAnswer[] | null)[]
  }>(sql`
    select d.player_id, d.total_score as total,
           (select json_agg((
              select json_agg(json_build_object(
                'atMs', a.at_ms, 'input', a.input, 'points', a.points, 'skips', a.skips))
              from round_answer a where a.round_id = r.id and a.status = 'answered'))
            from unnest(array[d.easy_round_id, d.medium_round_id, d.hard_round_id]) as r(id)
            where r.id is not null) as rounds
    from league_member m
    join league_player p on p.player_id = m.player_id
    join daily_progress d on d.player_id = m.player_id
     and d.daily_date between greatest(${week}::date, p.joined_date) and ${leagueSeasonLastDate(week)}::date
    where m.group_id = ${groupId}`)
  const form = await db.execute<{ player_id: string; rounds: number; points: number }>(sql`
    select d.player_id, sum(d.played_count)::int as rounds, sum(d.total_score)::int as points
    from league_member m
    join daily_progress d on d.player_id = m.player_id
     and d.daily_date >= ${week}::date - ${FORM_DAYS}::int and d.daily_date < ${week}::date
    where m.group_id = ${groupId}
    group by d.player_id`)

  const before = new Map(form.rows.map((f) => [f.player_id, f]))
  const weeks = new Map<string, { rounds: ReviewAnswer[][]; dayTotals: number[] }>()
  for (const day of played.rows) {
    const w = weeks.get(day.player_id) ?? { rounds: [], dayTotals: [] }
    w.dayTotals.push(day.total)
    w.rounds.push(...day.rounds.map((r) => r ?? []))
    weeks.set(day.player_id, w)
  }
  const held = new Map<string, LeagueReviewReason[]>()
  for (const [playerId, w] of weeks) {
    const reasons = reviewReasons({
      ...w,
      before: before.get(playerId) ?? { rounds: 0, points: 0 },
    })
    if (reasons.length > 0) held.set(playerId, reasons)
  }
  return held
}

export interface HeldWeek extends Record<string, unknown> {
  week: string
  tier: LeagueTier
  username: string
  playerCode: string
  rank: number
  points: number
  reasons: LeagueReviewReason[]
}

/** Every week waiting for a decision, oldest first. */
export async function heldWeeks(db: Reader): Promise<HeldWeek[]> {
  const { rows } = await db.execute<HeldWeek>(sql`
    select m.week_start::text as week, g.tier, p.username, p.player_code as "playerCode",
           m.final_rank as rank, m.final_points as points, m.review_reasons as reasons
    from league_member m
    join league_group g on g.id = m.group_id
    join player_profile p on p.player_id = m.player_id
    where m.review_status = 'held'
    order by m.week_start, m.final_points desc, p.player_code`)
  return rows
}

/**
 * A person's decision on a held week. `cleared`: the player gets the move up their place had earned, when
 * there are leagues to move to (ADR-0049). `upheld`: the
 * week doesn't count, so they stay where they are. False when nothing was held for that player and week.
 */
export function decideReview(
  db: Db,
  playerCode: string,
  week: string,
  decision: 'cleared' | 'upheld',
  now: number,
  tiersOpen: boolean,
): Promise<boolean> {
  const at = new Date(now)
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{
      player_id: string
      tier: LeagueTier
      rank: number
      points: number
      size: number
    }>(sql`
      select m.player_id, g.tier, m.final_rank as rank, m.final_points as points,
             (select count(*)::int from league_member o where o.group_id = m.group_id) as size
      from league_member m
      join league_group g on g.id = m.group_id
      join player_profile p on p.player_id = m.player_id
      where p.player_code = ${playerCode} and m.week_start = ${week}::date and m.review_status = 'held'
      for update of m`)
    const [held] = rows
    if (!held) return false
    const movesUp =
      tiersOpen &&
      decision === 'cleared' &&
      held.points > 0 &&
      held.rank <= leagueZones(held.size, held.tier).promoted
    await tx
      .update(leagueMember)
      .set({
        reviewStatus: decision,
        reviewedAt: at,
        ...(movesUp && { outcome: 'promoted' }),
      })
      .where(and(eq(leagueMember.playerId, held.player_id), eq(leagueMember.weekStart, week)))
    if (decision === 'cleared' && isLeagueWin(held))
      await tx.insert(leagueWin).values({ playerId: held.player_id, weekStart: week, wonAt: at })
    if (movesUp) {
      // Only from the league it was earned in: a later week may have moved the player already.
      await tx
        .update(leaguePlayer)
        .set({ tier: nextLeagueTier(held.tier, 'promoted'), updatedAt: at })
        .where(and(eq(leaguePlayer.playerId, held.player_id), eq(leaguePlayer.tier, held.tier)))
    }
    return true
  })
}

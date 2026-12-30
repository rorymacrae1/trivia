import { and, asc, eq, isNull, lt, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { LastLeagueWeek, LeagueView } from '@t10/contracts'
import {
  LEAGUE_SIZE,
  addDays,
  dailyKeyFromInstant,
  leagueSeasonEndsAt,
  leagueSeasonLastDate,
  leagueSeasonOf,
  nextLeagueTier,
  rankBoard,
  rankLeague,
  rankRecords,
  type LeagueOutcome,
  type LeagueRecordView,
  type LeagueTier,
} from '@t10/domain'
import type { Clock } from '../../platform/clock'
import type { Database, Db } from '../../platform/db'
import { uuidv7 } from '../../platform/ids'
import { ProblemError } from '../../platform/problem'
import type { KeyedRateLimitCheck } from '../../platform/rateLimit'
import { isMadeUpName, playerProfile, type Identity } from '../identity'
import { dailyProgress } from '../progress'
import { round } from '../rounds'
import { reasonsToHold } from './review'
import { leagueGroup, leagueMember, leaguePlayer, leagueWeek } from './tables'

/**
 * A season is a calendar month (ADR-0037). The tables, the API's `week` and the variables here say week, from when
 * leagues ran Monday to Sunday: `week` is the first day of the season.
 */

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Reader = Pick<Db, 'select'>

/**
 * How long after London midnight a week is settled. A Daily started at 23:59 may still run for its clock, six
 * rests and the grace (under 6 minutes), then waits for the sweeper; after this nothing can add to the week.
 */
export const SETTLE_AFTER_MS = 10 * 60_000

const settlesAt = (week: string) => leagueSeasonEndsAt(week) + SETTLE_AFTER_MS
// Column CHECKs hold these to the domain's values.
const tierOf = (value: string) => value as LeagueTier
const outcomeOf = (value: string) => value as LeagueOutcome
/** What the player is told. A cleared week reads like any other. */
const reviewOf = (status: string | null): Partial<Pick<LastLeagueWeek, 'review'>> =>
  status === 'held' || status === 'upheld' ? { review: status } : {}

type Level = 'easy' | 'medium' | 'hard'
const LEVEL_SCORE = {
  easy: dailyProgress.easyScore,
  medium: dailyProgress.mediumScore,
  hard: dailyProgress.hardScore,
} as const

/** One difficulty's sums over the week's Dailies. A day counts for it only when that difficulty was played. */
const levelColumns = <L extends Level>(level: L) => {
  const score = LEVEL_SCORE[level]
  return {
    [`${level}Points`]: sql<number>`coalesce(sum(${score}), 0)::int`,
    [`${level}BestDay`]: sql<number>`coalesce(max(${score}), 0)::int`,
    [`${level}Days`]: sql<number>`count(${score})::int`,
    // The row is updated when any difficulty is, so this is the last time a day with this one changed.
    [`${level}Last`]: sql<
      number | null
    >`(extract(epoch from max(${dailyProgress.updatedAt}) filter (where ${score} is not null)) * 1000)::float8`,
  } as Record<`${L}Points` | `${L}BestDay` | `${L}Days`, ReturnType<typeof sql<number>>> &
    Record<`${L}Last`, ReturnType<typeof sql<number | null>>>
}

/** The league's members, scored from their Dailies of the week since they joined. */
async function entriesOf(db: Reader, groupId: string, week: string) {
  return db
    .select({
      id: leagueMember.playerId,
      username: playerProfile.username,
      avatarId: playerProfile.avatarId,
      points: sql<number>`coalesce(sum(${dailyProgress.totalScore}), 0)::int`,
      bestDay: sql<number>`coalesce(max(${dailyProgress.totalScore}), 0)::int`,
      daysPlayed: sql<number>`count(${dailyProgress.dailyDate})::int`,
      lastFinishedAt: sql<
        number | null
      >`(extract(epoch from max(${dailyProgress.updatedAt})) * 1000)::float8`,
      ...levelColumns('easy'),
      ...levelColumns('medium'),
      ...levelColumns('hard'),
    })
    .from(leagueMember)
    .innerJoin(leaguePlayer, eq(leaguePlayer.playerId, leagueMember.playerId))
    .innerJoin(playerProfile, eq(playerProfile.playerId, leagueMember.playerId))
    .leftJoin(
      dailyProgress,
      and(
        eq(dailyProgress.playerId, leagueMember.playerId),
        sql`${dailyProgress.dailyDate} between greatest(${week}::date, ${leaguePlayer.joinedDate}) and ${leagueSeasonLastDate(week)}::date`,
      ),
    )
    .where(eq(leagueMember.groupId, groupId))
    .groupBy(leagueMember.playerId, playerProfile.username, playerProfile.avatarId)
}

type Row = Awaited<ReturnType<typeof entriesOf>>[number]

/** The same players ranked by one difficulty's points (ADR-0019 §7). Nobody moves because of these. */
function boardOf(rows: readonly Row[], level: Level, you: string) {
  const entries = rows.map((r) => ({
    id: r.id,
    username: r.username,
    avatarId: r.avatarId,
    points: r[`${level}Points`],
    bestDay: r[`${level}BestDay`],
    daysPlayed: r[`${level}Days`],
    lastFinishedAt: r[`${level}Last`],
  }))
  return rankBoard(entries).map(({ id, rank, username, avatarId, points, daysPlayed }) => ({
    rank,
    username,
    avatarId,
    points,
    daysPlayed,
    you: id === you,
  }))
}

/** Leaves out a season that a person decided didn't count (ADR-0024 §3). For a query that reads daily_progress. */
export const notVoided = sql`not exists (
  select 1 from league_member void
  where void.player_id = ${dailyProgress.playerId}
    and ${dailyProgress.dailyDate} between void.week_start and
      case when extract(day from void.week_start) = 1
        then (void.week_start + interval '1 month - 1 day')::date
        else void.week_start + 6 end
    and void.review_status = 'upheld')`

/**
 * The same members over every Daily since they joined, and today's alone (ADR-0037). A season a person decided didn't
 * count (ADR-0024 §3) adds no points here either.
 */
async function recordsOf(db: Reader, groupId: string, today: string) {
  const isToday = sql`${dailyProgress.dailyDate} = ${today}::date`
  return db
    .select({
      id: leagueMember.playerId,
      username: playerProfile.username,
      avatarId: playerProfile.avatarId,
      todayPoints: sql<number>`coalesce(sum(${dailyProgress.totalScore}) filter (where ${isToday}), 0)::int`,
      todayFinishedAt: sql<
        number | null
      >`(extract(epoch from max(${dailyProgress.updatedAt}) filter (where ${isToday})) * 1000)::float8`,
      totalPoints: sql<number>`coalesce(sum(${dailyProgress.totalScore}), 0)::int`,
      daysPlayed: sql<number>`count(${dailyProgress.dailyDate})::int`,
    })
    .from(leagueMember)
    .innerJoin(leaguePlayer, eq(leaguePlayer.playerId, leagueMember.playerId))
    .innerJoin(playerProfile, eq(playerProfile.playerId, leagueMember.playerId))
    .leftJoin(
      dailyProgress,
      and(
        eq(dailyProgress.playerId, leagueMember.playerId),
        sql`${dailyProgress.dailyDate} between ${leaguePlayer.joinedDate} and ${today}::date`,
        notVoided,
      ),
    )
    .where(eq(leagueMember.groupId, groupId))
    .groupBy(leagueMember.playerId, playerProfile.username, playerProfile.avatarId)
}

function recordBoard(
  rows: Awaited<ReturnType<typeof recordsOf>>,
  view: LeagueRecordView,
  you: string,
) {
  return rankRecords(rows, view).map((r) => ({
    rank: r.rank,
    username: r.username,
    avatarId: r.avatarId,
    value: r.value,
    daysPlayed: view === 'today' ? (r.todayFinishedAt === null ? 0 : 1) : r.daysPlayed,
    you: r.id === you,
  }))
}

/**
 * A finished Daily of the week, since joining. Table names are written out: inside a one-table select, Drizzle
 * drops them from column references, and `player_id = player_id` would match everyone.
 */
const playedInWeek = (week: string) => sql`exists (
  select 1 from daily_progress d
  where d.player_id = league_player.player_id
    and d.daily_date between greatest(${week}::date, league_player.joined_date)
      and ${leagueSeasonLastDate(week)}::date)`

export type Placement = 'placed' | 'not-joined' | 'not-played' | 'closed' | 'after-settling'

/**
 * Gives the player a place in the week's league of their tier: the oldest with room, else a new one. Idempotent.
 * Placing starts with the first finished Daily, so a league holds only people who are playing that week.
 */
export async function place(
  db: Db,
  playerId: string,
  week: string,
  now: number,
): Promise<Placement> {
  if (now >= settlesAt(week)) return 'closed'
  const at = new Date(now)
  return db.transaction(async (tx) => {
    const [eligible] = await tx
      .select({ played: playedInWeek(week).mapWith(Boolean) })
      .from(leaguePlayer)
      .where(eq(leaguePlayer.playerId, playerId))
    if (!eligible) return 'not-joined'
    if (!eligible.played) return 'not-played'

    // Last week decides this week's tier, so it goes first. The hourly job places whoever waited.
    const [unsettled] = await tx
      .select({ week: leagueWeek.weekStart })
      .from(leagueWeek)
      .where(and(lt(leagueWeek.weekStart, week), isNull(leagueWeek.settledAt)))
      .limit(1)
    if (unsettled) return 'after-settling'

    // One placement at a time per week, so a league never goes over its size.
    await tx.insert(leagueWeek).values({ weekStart: week }).onConflictDoNothing()
    await tx
      .select({ week: leagueWeek.weekStart })
      .from(leagueWeek)
      .where(eq(leagueWeek.weekStart, week))
      .for('update')
    const [already] = await tx
      .select({ groupId: leagueMember.groupId })
      .from(leagueMember)
      .where(and(eq(leagueMember.playerId, playerId), eq(leagueMember.weekStart, week)))
    if (already) return 'placed'
    const [me] = await tx
      .select({ tier: leaguePlayer.tier })
      .from(leaguePlayer)
      .where(eq(leaguePlayer.playerId, playerId))
    if (!me) return 'not-joined'

    const [open] = await tx
      .select({ id: leagueGroup.id })
      .from(leagueGroup)
      .where(
        and(
          eq(leagueGroup.weekStart, week),
          eq(leagueGroup.tier, me.tier),
          sql`(select count(*) from league_member m where m.group_id = league_group.id) < ${LEAGUE_SIZE}`,
        ),
      )
      .orderBy(asc(leagueGroup.createdAt), asc(leagueGroup.id))
      .limit(1)
    let groupId = open?.id
    if (groupId === undefined) {
      groupId = uuidv7(now)
      await tx
        .insert(leagueGroup)
        .values({ id: groupId, weekStart: week, tier: me.tier, createdAt: at })
    }
    await tx.insert(leagueMember).values({ playerId, weekStart: week, groupId, placedAt: at })
    return 'placed'
  })
}

/** Joins the main league from today; the place comes from `place`. Idempotent: the first day of joining stays. */
export async function enterMainLeague(db: Pick<Db, 'insert'>, playerId: string, now: number) {
  const at = new Date(now)
  await db
    .insert(leaguePlayer)
    .values({ playerId, joinedDate: dailyKeyFromInstant(now), createdAt: at, updatedAt: at })
    .onConflictDoNothing()
}

/** The `league.place` job: after a finished Daily, bound to the date the round started on. */
export async function placeAfterRound(db: Db, roundId: string, now: number) {
  const [r] = await db
    .select({ playerId: round.playerId, dailyDate: round.dailyDate })
    .from(round)
    .where(eq(round.id, roundId))
  if (!r || r.dailyDate === null) return { placement: 'round not found' }
  return { placement: await place(db, r.playerId, leagueSeasonOf(r.dailyDate), now) }
}

/** Settles one league, or returns null when none is left. Weeks that need a person's look are held (ADR-0024 §3). */
async function settleGroup(
  tx: Tx,
  week: string,
  now: Date,
): Promise<{ players: number; held: number } | null> {
  const [group] = await tx
    .select({ id: leagueGroup.id, tier: leagueGroup.tier })
    .from(leagueGroup)
    .where(and(eq(leagueGroup.weekStart, week), isNull(leagueGroup.settledAt)))
    .orderBy(asc(leagueGroup.id))
    .limit(1)
    .for('update', { skipLocked: true })
  if (!group) return null
  const tier = tierOf(group.tier)
  const entries = await entriesOf(tx, group.id, week)
  const held = await reasonsToHold(tx, group.id, week)
  const ranked = rankLeague(entries, tier, new Set(held.keys()))
  for (const m of ranked) {
    await tx
      .update(leagueMember)
      .set({
        finalPoints: m.points,
        finalRank: m.rank,
        outcome: m.outcome,
        ...(held.has(m.id) && { reviewStatus: 'held', reviewReasons: held.get(m.id) }),
      })
      .where(and(eq(leagueMember.playerId, m.id), eq(leagueMember.weekStart, week)))
    if (m.outcome !== 'stayed') {
      await tx
        .update(leaguePlayer)
        .set({ tier: nextLeagueTier(tier, m.outcome), updatedAt: now })
        .where(eq(leaguePlayer.playerId, m.id))
    }
  }
  await tx.update(leagueGroup).set({ settledAt: now }).where(eq(leagueGroup.id, group.id))
  return { players: ranked.length, held: held.size }
}

/**
 * The hourly `league.settle` job (ADR-0019 §5). Settles every week that is over, oldest first, one league per
 * transaction, then places players whose first Daily of this week came before last week was settled. Safe to
 * repeat and to stop half-way: a settled league is skipped.
 */
export async function settleLeagues(db: Db, now: number) {
  const at = new Date(now)
  let leagues = 0
  let players = 0
  let held = 0
  const open = await db
    .select({ week: leagueWeek.weekStart })
    .from(leagueWeek)
    .where(isNull(leagueWeek.settledAt))
    .orderBy(asc(leagueWeek.weekStart))
  for (const { week } of open) {
    // Not `break`: December 2026 starts before the last Monday week it overlaps, and ends after it (ADR-0037).
    if (now < settlesAt(week)) continue
    for (;;) {
      const settled = await db.transaction((tx) => settleGroup(tx, week, at))
      if (settled === null) break
      leagues++
      players += settled.players
      held += settled.held
    }
    // Not while another instance still holds one of its leagues.
    const done = await db
      .update(leagueWeek)
      .set({ settledAt: at })
      .where(
        and(
          eq(leagueWeek.weekStart, week),
          sql`not exists (select 1 from league_group g where g.week_start = ${week}::date and g.settled_at is null)`,
        ),
      )
      .returning({ week: leagueWeek.weekStart })
    if (done.length === 0) break
  }

  const thisWeek = leagueSeasonOf(dailyKeyFromInstant(now))
  const waiting = await db
    .select({ playerId: leaguePlayer.playerId })
    .from(leaguePlayer)
    .where(
      and(
        playedInWeek(thisWeek),
        sql`not exists (select 1 from league_member m where m.player_id = league_player.player_id and m.week_start = ${thisWeek}::date)`,
      ),
    )
    .orderBy(asc(leaguePlayer.playerId))
  let placed = 0
  for (const { playerId } of waiting) {
    if ((await place(db, playerId, thisWeek, now)) === 'placed') placed++
  }
  return {
    leaguesSettled: leagues,
    playersSettled: players,
    playersPlaced: placed,
    scoresHeld: held,
  }
}

export interface LeaguesDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  enabled: boolean
  /** ADR-0041: how many names one player may report. */
  nameReportLimit: KeyedRateLimitCheck
}

export interface Leagues {
  /** GET /league. A read: never creates a player or a place. */
  view(request: FastifyRequest, reply: FastifyReply): Promise<LeagueView>
  /** POST /league/join. Registered players only. Idempotent. */
  join(request: FastifyRequest, reply: FastifyReply): Promise<LeagueView>
  /** DELETE /league. Removes the player's league data; joining again starts in the lowest league. Idempotent. */
  leave(request: FastifyRequest, reply: FastifyReply): Promise<void>
  /** Reports a typed name in the player's own league (ADR-0041). Quietly does nothing when nobody there has it. */
  reportName(request: FastifyRequest, reply: FastifyReply, username: string): Promise<void>
}

export function createLeagues({
  database,
  clock,
  identity,
  enabled,
  nameReportLimit,
}: LeaguesDeps): Leagues {
  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  async function registered(request: FastifyRequest, reply: FastifyReply) {
    const session = await identity.currentSession(request, reply)
    const me = session ? await identity.me(session.playerId) : null
    return me?.kind === 'registered' ? me : null
  }

  async function lastWeekOf(playerId: string, thisWeek: string) {
    const [row] = await db()
      .select({
        tier: leagueGroup.tier,
        rank: leagueMember.finalRank,
        points: leagueMember.finalPoints,
        outcome: leagueMember.outcome,
        review: leagueMember.reviewStatus,
      })
      .from(leagueMember)
      .innerJoin(leagueGroup, eq(leagueGroup.id, leagueMember.groupId))
      .where(
        and(
          eq(leagueMember.playerId, playerId),
          eq(leagueMember.weekStart, leagueSeasonOf(addDays(thisWeek, -1))),
        ),
      )
    if (!row || row.rank === null || row.points === null || row.outcome === null) return null
    return {
      tier: tierOf(row.tier),
      rank: row.rank,
      points: row.points,
      outcome: outcomeOf(row.outcome),
      ...reviewOf(row.review),
    }
  }

  async function view(request: FastifyRequest, reply: FastifyReply): Promise<LeagueView> {
    if (!enabled) return { status: 'off' }
    const me = await registered(request, reply)
    if (!me) return { status: 'sign-in' }
    const today = dailyKeyFromInstant(clock.now())
    const weekStart = leagueSeasonOf(today)
    const [mine] = await db()
      .select({
        tier: leaguePlayer.tier,
        played: playedInWeek(weekStart).mapWith(Boolean),
        groupId: leagueMember.groupId,
        groupTier: leagueGroup.tier,
      })
      .from(leaguePlayer)
      .leftJoin(
        leagueMember,
        and(
          eq(leagueMember.playerId, leaguePlayer.playerId),
          eq(leagueMember.weekStart, weekStart),
        ),
      )
      .leftJoin(leagueGroup, eq(leagueGroup.id, leagueMember.groupId))
      .where(eq(leaguePlayer.playerId, me.playerId))
    if (!mine) return { status: 'not-joined', username: me.profile.username }

    const week = {
      firstDate: weekStart,
      lastDate: leagueSeasonLastDate(weekStart),
      endsAt: new Date(leagueSeasonEndsAt(weekStart)).toISOString(),
    }
    const lastWeek = await lastWeekOf(me.playerId, weekStart)
    if (mine.groupId === null || mine.groupTier === null) {
      return {
        status: 'waiting',
        reason: mine.played ? 'placing' : 'play',
        tier: tierOf(mine.tier),
        week,
        lastWeek,
      }
    }
    const tier = tierOf(mine.groupTier)
    const rows = await entriesOf(db(), mine.groupId, weekStart)
    const records = await recordsOf(db(), mine.groupId, today)
    const ranked = rankLeague(rows, tier)
    return {
      status: 'active',
      tier,
      week,
      boards: {
        easy: boardOf(rows, 'easy', me.playerId),
        medium: boardOf(rows, 'medium', me.playerId),
        hard: boardOf(rows, 'hard', me.playerId),
      },
      records: {
        today: recordBoard(records, 'today', me.playerId),
        allTime: recordBoard(records, 'allTime', me.playerId),
        average: recordBoard(records, 'average', me.playerId),
      },
      standings: ranked.map(({ id, rank, username, avatarId, points, daysPlayed, outcome }) => ({
        rank,
        username,
        avatarId,
        points,
        daysPlayed,
        you: id === me.playerId,
        outcome,
      })),
      reportableNames: rows
        .filter((r) => r.id !== me.playerId && !isMadeUpName(r.username))
        .map((r) => r.username),
      lastWeek,
    }
  }

  async function join(request: FastifyRequest, reply: FastifyReply): Promise<LeagueView> {
    if (!enabled) throw new ProblemError(404, 'leagues_off', 'Leagues are not available')
    const me = await registered(request, reply)
    if (!me) {
      throw new ProblemError(
        403,
        'registration_required',
        'Sign in to join a league',
        'Leagues are for players with an account.',
      )
    }
    const now = clock.now()
    await enterMainLeague(db(), me.playerId, now)
    // Today's Daily counts even when it was played just before joining.
    await place(db(), me.playerId, leagueSeasonOf(dailyKeyFromInstant(now)), now)
    return view(request, reply)
  }

  async function leave(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const session = await identity.currentSession(request, reply)
    if (session) await db().delete(leaguePlayer).where(eq(leaguePlayer.playerId, session.playerId))
  }

  /** The other player with this name in the reporter's own league this season, so only a name they can see. */
  async function sharesLeagueWith(playerId: string, username: string): Promise<string | null> {
    const mine = alias(leagueMember, 'mine')
    const [row] = await db()
      .select({ playerId: leagueMember.playerId })
      .from(mine)
      .innerJoin(leagueMember, eq(leagueMember.groupId, mine.groupId))
      .innerJoin(playerProfile, eq(playerProfile.playerId, leagueMember.playerId))
      .where(
        and(
          eq(mine.playerId, playerId),
          eq(mine.weekStart, leagueSeasonOf(dailyKeyFromInstant(clock.now()))),
          ne(leagueMember.playerId, playerId),
          eq(playerProfile.username, username),
        ),
      )
      .limit(1)
    return row?.playerId ?? null
  }

  async function reportName(
    request: FastifyRequest,
    reply: FastifyReply,
    username: string,
  ): Promise<void> {
    const reporter = await identity.registeredPlayer(request, reply)
    if (reporter === null)
      throw new ProblemError(403, 'registration_required', 'Sign in to report a name')
    await nameReportLimit(request, `player:${reporter}`)
    if (isMadeUpName(username)) return
    const owner = await sharesLeagueWith(reporter, username)
    // Nobody: the name was changed or its player left, so there is nothing more to do.
    if (owner !== null) await identity.replaceReportedName(owner, username)
  }

  return { view, join, leave, reportName }
}

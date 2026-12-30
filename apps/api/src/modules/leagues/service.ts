import { and, asc, desc, eq, isNull, lt, lte, ne, sql } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { LastLeagueWeek, LeagueView } from '@t10/contracts'
import {
  LEAGUE_SIZE,
  LEAGUE_TIERS,
  MONTH_SEASON,
  PLAYERS_TO_OPEN_TIERS,
  addDays,
  dailyKeyFromInstant,
  isLeagueWin,
  leagueSeasonEndsAt,
  leagueSeasonLastDate,
  leagueSeasonOf,
  nextLeagueTier,
  rankBoard,
  rankLeague,
  rankRecords,
  type LeagueOutcome,
  type LeagueRecord,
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
import { perLevel, recordColumns, weekColumns, type Level } from './points'
import { reasonsToHold } from './review'
import { leagueGroup, leagueMember, leaguePlayer, leagueWeek, leagueWin } from './tables'

/**
 * A season is a week, Monday to Sunday (ADR-0046); `week` is its first day. December 2026 is the exception, a month cut
 * short (`MONTH_SEASON`).
 */

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Reader = Pick<Db, 'select'>

/**
 * How long after London midnight a week is settled. A Daily started at 23:59 may still run for its clock, six
 * rests and the grace (under 6 minutes), then waits for the sweeper; after this nothing can add to the week.
 */
export const SETTLE_AFTER_MS = 10 * 60_000

/** The job looks every ten minutes from the hour, so on the minute a week can be settled; the rest is its own time. */
const SETTLE_WITHIN_MS = 5 * 60_000

const settlesAt = (week: string) => leagueSeasonEndsAt(week) + SETTLE_AFTER_MS
// Column CHECKs hold these to the domain's values.
const tierOf = (value: string) => value as LeagueTier
const outcomeOf = (value: string) => value as LeagueOutcome
/** What the player is told. A cleared week reads like any other. */
const reviewOf = (status: string | null): Partial<Pick<LastLeagueWeek, 'review'>> =>
  status === 'held' || status === 'upheld' ? { review: status } : {}

/** The league's members, scored from their Dailies of the week since they joined. */
async function entriesOf(db: Reader, groupId: string, week: string) {
  return db
    .select({
      id: leagueMember.playerId,
      username: playerProfile.username,
      avatarId: playerProfile.avatarId,
      settled: leagueMember.outcome,
      ...weekColumns('overall'),
      easy: weekColumns('easy'),
      medium: weekColumns('medium'),
      hard: weekColumns('hard'),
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
    .groupBy(
      leagueMember.playerId,
      leagueMember.outcome,
      playerProfile.username,
      playerProfile.avatarId,
    )
}

type Row = Awaited<ReturnType<typeof entriesOf>>[number]

/** The same players ranked by one difficulty's points (ADR-0019 §7). Nobody moves because of these. */
function boardOf(rows: readonly Row[], level: Level, you: string) {
  const entries = rows.map(({ id, username, avatarId, [level]: sums }) => ({
    id,
    username,
    avatarId,
    ...sums,
  }))
  return rankBoard(entries).map(({ id, rank, username, avatarId, points, weekDays }) => ({
    rank,
    username,
    avatarId,
    points,
    daysPlayed: weekDays,
    you: id === you,
  }))
}

/** Leaves out a week that a person decided didn't count (ADR-0024 §3). For a query that reads daily_progress. */
export const notVoided = sql`not exists (
  select 1 from league_member void
  where void.player_id = ${dailyProgress.playerId}
    and ${dailyProgress.dailyDate} between void.week_start and
      case when void.week_start = ${MONTH_SEASON.firstDate}::date
        then ${MONTH_SEASON.lastDate}::date
        else void.week_start + 6 end
    and void.review_status = 'upheld')`

/**
 * The same members over every Daily since they joined, and today's alone (ADR-0037). A week a person decided didn't
 * count (ADR-0024 §3) adds no points here either.
 */
async function recordsOf(db: Reader, groupId: string, today: string) {
  return db
    .select({
      id: leagueMember.playerId,
      username: playerProfile.username,
      avatarId: playerProfile.avatarId,
      ...recordColumns('overall', today),
      easy: recordColumns('easy', today),
      medium: recordColumns('medium', today),
      hard: recordColumns('hard', today),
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

type Ranked = LeagueRecord & {
  username: string
  avatarId: string
  /** Only ever set for a private league (ADR-0048 §8). */
  medals?: ShownMedal[] | undefined
}
export interface ShownMedal {
  id: string
  tier: string
}

/** One view as it is sent. `isYou` instead of an id: no player id leaves the server. */
export function recordBoard<T extends Ranked>(
  rows: readonly T[],
  view: LeagueRecordView,
  isYou: (row: T) => boolean,
) {
  return rankRecords(rows, view).map((r) => ({
    rank: r.rank,
    username: r.username,
    avatarId: r.avatarId,
    value: r.value,
    daysPlayed: view === 'today' ? (r.todayFinishedAt === null ? 0 : 1) : r.daysPlayed,
    you: isYou(r),
    ...(r.medals && { medals: r.medals }),
  }))
}

/** Every view that isn't the week. */
export const recordBoards = <T extends Ranked>(rows: readonly T[], isYou: (row: T) => boolean) => ({
  today: recordBoard(rows, 'today', isYou),
  allTime: recordBoard(rows, 'allTime', isYou),
  average: recordBoard(rows, 'average', isYou),
})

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

/** The oldest league of the week and tier with room, else a new one. The caller holds the week's row. */
async function groupWithRoom(tx: Tx, week: string, tier: LeagueTier, now: number): Promise<string> {
  const [open] = await tx
    .select({ id: leagueGroup.id })
    .from(leagueGroup)
    .where(
      and(
        eq(leagueGroup.weekStart, week),
        eq(leagueGroup.tier, tier),
        sql`(select count(*) from league_member m where m.group_id = league_group.id) < ${LEAGUE_SIZE}`,
      ),
    )
    .orderBy(asc(leagueGroup.createdAt), asc(leagueGroup.id))
    .limit(1)
  if (open) return open.id
  const id = uuidv7(now)
  await tx.insert(leagueGroup).values({ id, weekStart: week, tier, createdAt: new Date(now) })
  return id
}

/**
 * Brings everyone back to Bronze, those with a place this week too, while the leagues above it are closed (ADR-0049).
 * Points aren't stored with a place, so nothing is lost. The leagues they leave stay behind, empty. Returns how many
 * places moved.
 */
async function backToBronze(db: Db, week: string, now: number): Promise<number> {
  const [bronze] = LEAGUE_TIERS
  return db.transaction(async (tx) => {
    // The same lock as placing, so a league never goes over its size.
    await tx
      .select({ week: leagueWeek.weekStart })
      .from(leagueWeek)
      .where(eq(leagueWeek.weekStart, week))
      .for('update')
    await tx
      .update(leaguePlayer)
      .set({ tier: bronze, updatedAt: new Date(now) })
      .where(ne(leaguePlayer.tier, bronze))
    const above = await tx
      .select({ playerId: leagueMember.playerId })
      .from(leagueMember)
      .innerJoin(leagueGroup, eq(leagueGroup.id, leagueMember.groupId))
      .where(and(eq(leagueMember.weekStart, week), ne(leagueGroup.tier, bronze)))
      .orderBy(asc(leagueMember.placedAt), asc(leagueMember.playerId))
    for (const { playerId } of above) {
      const groupId = await groupWithRoom(tx, week, bronze, now)
      await tx
        .update(leagueMember)
        .set({ groupId })
        .where(and(eq(leagueMember.playerId, playerId), eq(leagueMember.weekStart, week)))
    }
    return above.length
  })
}

/**
 * Gives the player a place in the week's league of their tier, or of Bronze while that is the only one. Idempotent.
 * Placing starts with the first finished Daily, so a league holds only people who are playing that week.
 */
export async function place(
  db: Db,
  playerId: string,
  week: string,
  now: number,
  tiersOpen: boolean,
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

    // Last week decides this week's tier, so it goes first. The `league.settle` job places whoever waited.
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

    const groupId = await groupWithRoom(
      tx,
      week,
      tiersOpen ? tierOf(me.tier) : LEAGUE_TIERS[0],
      now,
    )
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
export async function placeAfterRound(db: Db, roundId: string, now: number, tiersOpen: boolean) {
  const [r] = await db
    .select({ playerId: round.playerId, dailyDate: round.dailyDate })
    .from(round)
    .where(eq(round.id, roundId))
  if (!r || r.dailyDate === null) return { placement: 'round not found' }
  return { placement: await place(db, r.playerId, leagueSeasonOf(r.dailyDate), now, tiersOpen) }
}

/** Settles one league, or returns null when none is left. Weeks that need a person's look are held (ADR-0024 §3). */
async function settleGroup(
  tx: Tx,
  week: string,
  now: Date,
  tiersOpen: boolean,
): Promise<{ players: string[]; held: number } | null> {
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
  const ranked = rankLeague(entries, tier, new Set(held.keys()), tiersOpen)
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
    if (!held.has(m.id) && isLeagueWin({ rank: m.rank, points: m.points, size: ranked.length }))
      await tx.insert(leagueWin).values({ playerId: m.id, weekStart: week, wonAt: now })
    if (m.outcome !== 'stayed') {
      await tx
        .update(leaguePlayer)
        .set({ tier: nextLeagueTier(tier, m.outcome), updatedAt: now })
        .where(eq(leaguePlayer.playerId, m.id))
    }
  }
  await tx.update(leagueGroup).set({ settledAt: now }).where(eq(leagueGroup.id, group.id))
  return { players: ranked.map((m) => m.id), held: held.size }
}

/**
 * The `league.settle` job, every ten minutes (ADR-0047). Settles every week that is over, oldest first, one league per
 * transaction, then places players whose first Daily of this week came before last week was settled. Safe to
 * repeat and to stop half-way: a settled league is skipped. `onSettled` gets the players of each league once its
 * results are saved.
 */
export async function settleLeagues(
  db: Db,
  now: number,
  tiersOpen: boolean,
  onSettled: (playerIds: readonly string[]) => Promise<void> = async () => {},
) {
  const at = new Date(now)
  let leagues = 0
  let players = 0
  let held = 0
  let tiersCanOpen = false
  const open = await db
    .select({ week: leagueWeek.weekStart })
    .from(leagueWeek)
    .where(isNull(leagueWeek.settledAt))
    .orderBy(asc(leagueWeek.weekStart))
  for (const { week } of open) {
    if (now < settlesAt(week)) continue
    let playedThen = 0
    for (;;) {
      const settled = await db.transaction((tx) => settleGroup(tx, week, at, tiersOpen))
      if (settled === null) break
      leagues++
      players += settled.players.length
      playedThen += settled.players.length
      held += settled.held
      await onSettled(settled.players)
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
    if (!tiersOpen && playedThen >= PLAYERS_TO_OPEN_TIERS) tiersCanOpen = true
    if (done.length === 0) break
  }

  const thisWeek = leagueSeasonOf(dailyKeyFromInstant(now))
  const broughtBack = tiersOpen ? 0 : await backToBronze(db, thisWeek, now)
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
    if ((await place(db, playerId, thisWeek, now, tiersOpen)) === 'placed') placed++
  }
  return {
    leaguesSettled: leagues,
    playersSettled: players,
    playersPlaced: placed,
    scoresHeld: held,
    broughtBack,
    tiersCanOpen,
  }
}

export interface LeaguesDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  enabled: boolean
  /** ADR-0049: whether there are leagues above Bronze. */
  tiersOpen: boolean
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
  tiersOpen,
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

  /**
   * The league the player was in the week before, and how it ended once that is settled. Not one they were put in after
   * its last day: until 30 December 2026 the server still placed new players in December's (ADR-0046).
   */
  async function lastWeekOf(playerId: string, thisWeek: string) {
    const week = leagueSeasonOf(addDays(thisWeek, -1))
    const [row] = await db()
      .select({
        groupId: leagueGroup.id,
        settledAt: leagueGroup.settledAt,
        tier: leagueGroup.tier,
        rank: leagueMember.finalRank,
        points: leagueMember.finalPoints,
        outcome: leagueMember.outcome,
        review: leagueMember.reviewStatus,
      })
      .from(leagueMember)
      .innerJoin(leagueGroup, eq(leagueGroup.id, leagueMember.groupId))
      .innerJoin(leaguePlayer, eq(leaguePlayer.playerId, leagueMember.playerId))
      .where(
        and(
          eq(leagueMember.playerId, playerId),
          eq(leagueMember.weekStart, week),
          lte(leaguePlayer.joinedDate, leagueSeasonLastDate(week)),
        ),
      )
    if (!row) return null
    const tier = tierOf(row.tier)
    const result: LastLeagueWeek | null =
      row.rank === null || row.points === null || row.outcome === null
        ? null
        : {
            tier,
            rank: row.rank,
            points: row.points,
            // A move that was undone when Bronze became the only league isn't told (ADR-0049).
            outcome: tiersOpen ? outcomeOf(row.outcome) : 'stayed',
            ...reviewOf(row.review),
          }
    return { week, groupId: row.groupId, tier, final: row.settledAt !== null, result }
  }

  /** When the results still being added up are due, or null when every week before this one is settled. */
  async function resultsDue(thisWeek: string): Promise<number | null> {
    const [open] = await db()
      .select({ week: leagueWeek.weekStart })
      .from(leagueWeek)
      .where(and(lt(leagueWeek.weekStart, thisWeek), isNull(leagueWeek.settledAt)))
      .orderBy(desc(leagueWeek.weekStart))
      .limit(1)
    return open ? settlesAt(open.week) + SETTLE_WITHIN_MS : null
  }

  /** Every table of one league, as this player sees it. */
  async function tablesOf(
    groupId: string,
    tier: LeagueTier,
    week: string,
    today: string,
    you: string,
  ) {
    const rows = await entriesOf(db(), groupId, week)
    const records = await recordsOf(db(), groupId, today)
    const isYou = (r: { id: string }) => r.id === you
    return {
      tier,
      boards: perLevel((level) => boardOf(rows, level, you)),
      records: recordBoards(records, isYou),
      levelRecords: perLevel((level) =>
        recordBoards(
          records.map((r) => ({ ...r, ...r[level] })),
          isYou,
        ),
      ),
      standings: rankLeague(rows, tier, new Set(), tiersOpen).map((r) => ({
        rank: r.rank,
        username: r.username,
        avatarId: r.avatarId,
        points: r.points,
        daysPlayed: r.weekDays,
        you: isYou(r),
        // Once settled, what did happen: a week held for review can change who moved (ADR-0024 §3).
        outcome: r.settled === null || !tiersOpen ? r.outcome : outcomeOf(r.settled),
      })),
      reportableNames: rows
        .filter((r) => !isYou(r) && !isMadeUpName(r.username))
        .map((r) => r.username),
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
        joinedDate: leaguePlayer.joinedDate,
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
    const last = await lastWeekOf(me.playerId, weekStart)
    const lastWeek = last?.result ?? null
    const firstWeek = mine.joinedDate >= weekStart
    if (mine.groupId === null || mine.groupTier === null) {
      const due = await resultsDue(weekStart)
      return {
        status: 'waiting',
        reason: mine.played ? 'placing' : 'play',
        tier: tierOf(mine.tier),
        week,
        lastWeek,
        firstWeek,
        ...(due !== null && { resultsAt: new Date(due).toISOString() }),
        ...(last && {
          lastTable: {
            final: last.final,
            ...(await tablesOf(last.groupId, last.tier, last.week, today, me.playerId)),
          },
        }),
      }
    }
    return {
      status: 'active',
      week,
      ...(await tablesOf(mine.groupId, tierOf(mine.groupTier), weekStart, today, me.playerId)),
      lastWeek,
      firstWeek,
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
    await place(db(), me.playerId, leagueSeasonOf(dailyKeyFromInstant(now)), now, tiersOpen)
    return view(request, reply)
  }

  async function leave(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const session = await identity.currentSession(request, reply)
    if (session) await db().delete(leaguePlayer).where(eq(leaguePlayer.playerId, session.playerId))
  }

  /**
   * The other player with this name on the table the reporter is shown: this week's league, or last week's until they
   * have a place (ADR-0047).
   */
  async function sharesLeagueWith(playerId: string, username: string): Promise<string | null> {
    const thisWeek = leagueSeasonOf(dailyKeyFromInstant(clock.now()))
    const [mine] = await db()
      .select({ groupId: leagueMember.groupId })
      .from(leagueMember)
      .where(and(eq(leagueMember.playerId, playerId), eq(leagueMember.weekStart, thisWeek)))
    const groupId = mine?.groupId ?? (await lastWeekOf(playerId, thisWeek))?.groupId
    if (groupId === undefined) return null
    const [row] = await db()
      .select({ playerId: leagueMember.playerId })
      .from(leagueMember)
      .innerJoin(playerProfile, eq(playerProfile.playerId, leagueMember.playerId))
      .where(
        and(
          eq(leagueMember.groupId, groupId),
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

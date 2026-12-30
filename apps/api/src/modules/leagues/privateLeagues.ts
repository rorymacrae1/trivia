import { randomInt, randomUUID } from 'node:crypto'
import { and, asc, count, eq, inArray, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { PrivateLeague, PrivateLeagueInvite, PrivateLeagueList } from '@t10/contracts'
import {
  INVITE_ALPHABET,
  INVITE_LENGTH,
  PRIVATE_LEAGUES_PER_PLAYER,
  PRIVATE_LEAGUE_SIZE,
  dailyKeyFromInstant,
  leagueSeasonEndsAt,
  leagueSeasonLastDate,
  leagueSeasonOf,
  rankBoard,
  rankRecords,
  type LeagueRecordView,
} from '@t10/domain'
import type { Db } from '../../platform/db'
import { uuidv7 } from '../../platform/ids'
import { ProblemError } from '../../platform/problem'
import { isMadeUpName, isNameDisallowed, playerProfile, shownPrivately } from '../identity'
import { dailyProgress } from '../progress'
import { enterMainLeague, notVoided, place, type LeaguesDeps } from './service'
import { privateLeague, privateLeagueMember } from './tables'

/**
 * Private leagues (ADR-0040): one table for people who were given the invite. There is no list or search of them, and
 * nothing in them is typed by a player. Points are read from daily_progress, as in the main league.
 */

const pick = (words: readonly string[]) => words[randomInt(words.length)] ?? ''

const FIRST = [
  'Brave',
  'Bright',
  'Clever',
  'Cosmic',
  'Daring',
  'Golden',
  'Happy',
  'Jolly',
  'Lively',
  'Lucky',
  'Mighty',
  'Nimble',
  'Plucky',
  'Quick',
  'Sharp',
  'Shiny',
  'Snappy',
  'Sunny',
  'Swift',
  'Zesty',
]
const SECOND = [
  'Badgers',
  'Comets',
  'Dolphins',
  'Falcons',
  'Foxes',
  'Geckos',
  'Herons',
  'Koalas',
  'Magpies',
  'Meteors',
  'Otters',
  'Pandas',
  'Penguins',
  'Puffins',
  'Quokkas',
  'Ravens',
  'Robins',
  'Rockets',
  'Wombats',
  'Zebras',
]
const newName = () => `${pick(FIRST)} ${pick(SECOND)}`

/** A typed league name must pass the same check as a typed player name (ADR-0041), with and without its spaces. */
const checkTypedName = (name: string) => {
  if (isNameDisallowed(name) || isNameDisallowed(name.replace(/ /g, '')))
    throw new ProblemError(422, 'name_not_allowed', 'Name not allowed')
}

/** About 150 billion codes, from a secure source: too many to find one by trying. */
const newCode = () =>
  Array.from(
    { length: INVITE_LENGTH },
    () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)],
  ).join('')

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Reader = Pick<Db, 'select'>

/** Every member of these leagues, longest first, with their points since each joined. */
async function membersOf(db: Reader, leagueIds: string[], today: string) {
  const season = leagueSeasonOf(today)
  const inSeason = sql`${dailyProgress.dailyDate} >= ${season}::date`
  const isToday = sql`${dailyProgress.dailyDate} = ${today}::date`
  const lastOf = (when: ReturnType<typeof sql>) =>
    sql<
      number | null
    >`(extract(epoch from max(${dailyProgress.updatedAt}) filter (where ${when})) * 1000)::float8`
  return db
    .select({
      id: privateLeagueMember.id,
      leagueId: privateLeagueMember.leagueId,
      playerId: privateLeagueMember.playerId,
      username: shownPrivately,
      avatarId: playerProfile.avatarId,
      points: sql<number>`coalesce(sum(${dailyProgress.totalScore}) filter (where ${inSeason}), 0)::int`,
      bestDay: sql<number>`coalesce(max(${dailyProgress.totalScore}) filter (where ${inSeason}), 0)::int`,
      seasonDays: sql<number>`(count(${dailyProgress.dailyDate}) filter (where ${inSeason}))::int`,
      lastFinishedAt: lastOf(inSeason),
      todayPoints: sql<number>`coalesce(sum(${dailyProgress.totalScore}) filter (where ${isToday}), 0)::int`,
      todayFinishedAt: lastOf(isToday),
      totalPoints: sql<number>`coalesce(sum(${dailyProgress.totalScore}), 0)::int`,
      daysPlayed: sql<number>`count(${dailyProgress.dailyDate})::int`,
    })
    .from(privateLeagueMember)
    .innerJoin(playerProfile, eq(playerProfile.playerId, privateLeagueMember.playerId))
    .leftJoin(
      dailyProgress,
      and(
        eq(dailyProgress.playerId, privateLeagueMember.playerId),
        sql`${dailyProgress.dailyDate} between ${privateLeagueMember.joinedDate} and ${today}::date`,
        notVoided,
      ),
    )
    .where(inArray(privateLeagueMember.leagueId, leagueIds))
    .groupBy(privateLeagueMember.id, playerProfile.playerId)
    .orderBy(asc(privateLeagueMember.joinedOrder))
}

/** A job: leagues whose last member deleted their account. Leaving deletes an empty league at once. */
export async function deleteEmptyPrivateLeagues(db: Db) {
  const gone = await db
    .delete(privateLeague)
    .where(
      sql`not exists (select 1 from private_league_member m where m.league_id = "private_league"."id")`,
    )
    .returning({ id: privateLeague.id })
  return { privateLeaguesDeleted: gone.length }
}

const noLeague = () => new ProblemError(404, 'league_not_found', 'No such league')
const noInvite = () =>
  new ProblemError(404, 'invite_not_found', 'No such invite', 'The code is wrong or was replaced.')

export function createPrivateLeagues({
  database,
  clock,
  identity,
  enabled,
  nameReportLimit,
}: LeaguesDeps) {
  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  /** The signed-in player. Everything but the list needs one. */
  async function player(request: FastifyRequest, reply: FastifyReply): Promise<string> {
    if (!enabled) throw new ProblemError(404, 'leagues_off', 'Leagues are not available')
    const playerId = await identity.registeredPlayer(request, reply)
    if (playerId) return playerId
    throw new ProblemError(
      403,
      'registration_required',
      'Sign in to use private leagues',
      'Leagues are for players with an account.',
    )
  }

  const today = () => dailyKeyFromInstant(clock.now())

  async function show(playerId: string, leagueId: string): Promise<PrivateLeague> {
    const [league] = await db().select().from(privateLeague).where(eq(privateLeague.id, leagueId))
    const members = league ? await membersOf(db(), [leagueId], today()) : []
    // The same answer whether or not the league exists.
    if (!league || !members.some((m) => m.playerId === playerId)) throw noLeague()
    const season = leagueSeasonOf(today())
    const board = (view: LeagueRecordView) =>
      rankRecords(members, view).map((m) => ({
        rank: m.rank,
        username: m.username,
        avatarId: m.avatarId,
        value: m.value,
        daysPlayed: view === 'today' ? (m.todayFinishedAt === null ? 0 : 1) : m.daysPlayed,
        you: m.playerId === playerId,
      }))
    return {
      id: league.id,
      name: league.name,
      week: {
        firstDate: season,
        lastDate: leagueSeasonLastDate(season),
        endsAt: new Date(leagueSeasonEndsAt(season)).toISOString(),
      },
      boards: {
        season: rankBoard(members).map((m) => ({
          rank: m.rank,
          username: m.username,
          avatarId: m.avatarId,
          value: m.points,
          daysPlayed: m.seasonDays,
          you: m.playerId === playerId,
        })),
        today: board('today'),
        allTime: board('allTime'),
        average: board('average'),
      },
      reportableNames: members
        .filter((m) => m.playerId !== playerId && !isMadeUpName(m.username))
        .map((m) => m.username),
      organiser:
        members[0]?.playerId === playerId
          ? {
              code: league.inviteCode,
              members: members.slice(1).map((m) => ({ memberId: m.id, username: m.username })),
            }
          : null,
    }
  }

  async function assertRoomForOneMore(tx: Tx, playerId: string) {
    const [mine] = await tx
      .select({ n: count() })
      .from(privateLeagueMember)
      .where(eq(privateLeagueMember.playerId, playerId))
    if ((mine?.n ?? 0) >= PRIVATE_LEAGUES_PER_PLAYER)
      throw new ProblemError(409, 'too_many_leagues', 'You are in too many private leagues')
  }

  /**
   * Locks the league, so joining, leaving and removing happen one at a time, then reads its members, longest first.
   * Two statements: the second must see what the previous holder of the lock did.
   */
  async function lockMembers(tx: Tx, leagueId: string) {
    await tx
      .select({ id: privateLeague.id })
      .from(privateLeague)
      .where(eq(privateLeague.id, leagueId))
      .for('update')
    return tx
      .select({ id: privateLeagueMember.id, playerId: privateLeagueMember.playerId })
      .from(privateLeagueMember)
      .where(eq(privateLeagueMember.leagueId, leagueId))
      .orderBy(asc(privateLeagueMember.joinedOrder))
  }

  async function asOrganiser(
    playerId: string,
    leagueId: string,
    act: (tx: Tx, members: { id: string; playerId: string }[]) => Promise<void>,
  ) {
    await db().transaction(async (tx) => {
      const members = await lockMembers(tx, leagueId)
      if (!members.some((m) => m.playerId === playerId)) throw noLeague()
      if (members[0]?.playerId !== playerId)
        throw new ProblemError(403, 'not_organiser', 'Only the organiser can do that')
      await act(tx, members)
    })
    return show(playerId, leagueId)
  }

  const setCode = (tx: Tx, leagueId: string) =>
    tx.update(privateLeague).set({ inviteCode: newCode() }).where(eq(privateLeague.id, leagueId))

  return {
    /** A read: never creates a player. */
    async list(request: FastifyRequest, reply: FastifyReply): Promise<PrivateLeagueList> {
      if (!enabled) return { status: 'off' }
      const playerId = await identity.registeredPlayer(request, reply)
      if (!playerId) return { status: 'sign-in' }
      const leagues = await db()
        .select({ id: privateLeague.id, name: privateLeague.name })
        .from(privateLeagueMember)
        .innerJoin(privateLeague, eq(privateLeague.id, privateLeagueMember.leagueId))
        .where(eq(privateLeagueMember.playerId, playerId))
        .orderBy(asc(privateLeagueMember.joinedOrder))
      if (leagues.length === 0) return { status: 'ready', leagues: [] }
      const members = await membersOf(
        db(),
        leagues.map((l) => l.id),
        today(),
      )
      return {
        status: 'ready',
        leagues: leagues.flatMap((l) => {
          const table = rankBoard(members.filter((m) => m.leagueId === l.id))
          const me = table.find((m) => m.playerId === playerId)
          return me ? [{ ...l, players: table.length, rank: me.rank }] : []
        }),
      }
    },

    /** Joins the main league too, as the page says (ADR-0040). */
    async create(
      request: FastifyRequest,
      reply: FastifyReply,
      typed: string | undefined,
    ): Promise<PrivateLeague> {
      const playerId = await player(request, reply)
      if (typed !== undefined) checkTypedName(typed)
      const now = clock.now()
      const leagueId = uuidv7(now)
      await db().transaction(async (tx) => {
        await assertRoomForOneMore(tx, playerId)
        await tx.insert(privateLeague).values({
          id: leagueId,
          name: typed ?? newName(),
          inviteCode: newCode(),
          createdAt: new Date(now),
        })
        await tx
          .insert(privateLeagueMember)
          .values({ id: randomUUID(), leagueId, playerId, joinedDate: today() })
        await enterMainLeague(tx, playerId, now)
      })
      // Today's Daily counts even when it was played just before joining.
      await place(db(), playerId, leagueSeasonOf(today()), now)
      return show(playerId, leagueId)
    },

    /** Quietly does nothing when nobody the player shares a private league with has that name (ADR-0041). */
    async reportName(
      request: FastifyRequest,
      reply: FastifyReply,
      username: string,
    ): Promise<void> {
      const reporter = await identity.registeredPlayer(request, reply)
      if (reporter === null)
        throw new ProblemError(403, 'registration_required', 'Sign in to report a name')
      await nameReportLimit(request, `player:${reporter}`)
      if (isMadeUpName(username)) return
      const mine = alias(privateLeagueMember, 'mine')
      const [row] = await db()
        .select({ playerId: privateLeagueMember.playerId })
        .from(mine)
        .innerJoin(privateLeagueMember, eq(privateLeagueMember.leagueId, mine.leagueId))
        .innerJoin(playerProfile, eq(playerProfile.playerId, privateLeagueMember.playerId))
        .where(
          and(
            eq(mine.playerId, reporter),
            ne(privateLeagueMember.playerId, reporter),
            eq(shownPrivately, username),
          ),
        )
        .limit(1)
      if (row) await identity.replaceReportedName(row.playerId, username)
    },

    async view(request: FastifyRequest, reply: FastifyReply, leagueId: string) {
      return show(await player(request, reply), leagueId)
    },

    async invite(
      request: FastifyRequest,
      reply: FastifyReply,
      code: string,
    ): Promise<PrivateLeagueInvite> {
      const playerId = await player(request, reply)
      const rows = await db()
        .select({
          id: privateLeague.id,
          name: privateLeague.name,
          playerId: privateLeagueMember.playerId,
        })
        .from(privateLeague)
        .innerJoin(privateLeagueMember, eq(privateLeagueMember.leagueId, privateLeague.id))
        .where(eq(privateLeague.inviteCode, code))
      const league = rows[0]
      if (!league) throw noInvite()
      return {
        name: league.name,
        players: rows.length,
        full: rows.length >= PRIVATE_LEAGUE_SIZE,
        joinedId: rows.some((r) => r.playerId === playerId) ? league.id : null,
      }
    },

    /**
     * Joins the main league too, as the invite page says (ADR-0040). Idempotent: someone already in this private
     * league isn't put back in a main league they have left.
     */
    async join(request: FastifyRequest, reply: FastifyReply, code: string): Promise<PrivateLeague> {
      const playerId = await player(request, reply)
      const now = clock.now()
      const { leagueId, isNew } = await db().transaction(async (tx) => {
        const byCode = () =>
          tx
            .select({ id: privateLeague.id })
            .from(privateLeague)
            .where(eq(privateLeague.inviteCode, code))
        const [league] = await byCode()
        if (!league) throw noInvite()
        const members = await lockMembers(tx, league.id)
        if (members.some((m) => m.playerId === playerId))
          return { leagueId: league.id, isNew: false }
        // Read again under the lock: the organiser may just have replaced the code. An empty league is about to be
        // deleted.
        if (members.length === 0 || (await byCode()).length === 0) throw noInvite()
        if (members.length >= PRIVATE_LEAGUE_SIZE)
          throw new ProblemError(409, 'league_full', 'This league is full')
        await assertRoomForOneMore(tx, playerId)
        await tx
          .insert(privateLeagueMember)
          .values({ id: randomUUID(), leagueId: league.id, playerId, joinedDate: today() })
        await enterMainLeague(tx, playerId, now)
        return { leagueId: league.id, isNew: true }
      })
      // Today's Daily counts even when it was played just before joining.
      if (isNew) await place(db(), playerId, leagueSeasonOf(today()), now)
      return show(playerId, leagueId)
    },

    /** Idempotent. The last one out takes the league with them. */
    async leave(request: FastifyRequest, reply: FastifyReply, leagueId: string): Promise<void> {
      const playerId = await player(request, reply)
      await db().transaction(async (tx) => {
        const members = await lockMembers(tx, leagueId)
        const me = members.find((m) => m.playerId === playerId)
        if (!me) return
        await tx.delete(privateLeagueMember).where(eq(privateLeagueMember.id, me.id))
        if (members.length === 1)
          await tx.delete(privateLeague).where(eq(privateLeague.id, leagueId))
      })
    },

    /** Replaces the invite too, or the player could walk straight back in. */
    async remove(
      request: FastifyRequest,
      reply: FastifyReply,
      leagueId: string,
      memberId: string,
    ): Promise<PrivateLeague> {
      const playerId = await player(request, reply)
      return asOrganiser(playerId, leagueId, async (tx, members) => {
        const target = members.find((m) => m.id === memberId)
        if (!target) return
        if (target.playerId === playerId)
          throw new ProblemError(409, 'cannot_remove_self', 'Leave the league instead')
        await tx.delete(privateLeagueMember).where(eq(privateLeagueMember.id, memberId))
        await setCode(tx, leagueId)
      })
    },

    async newInvite(request: FastifyRequest, reply: FastifyReply, leagueId: string) {
      return asOrganiser(await player(request, reply), leagueId, async (tx) => {
        await setCode(tx, leagueId)
      })
    },

    async rename(request: FastifyRequest, reply: FastifyReply, leagueId: string, name: string) {
      checkTypedName(name)
      return asOrganiser(await player(request, reply), leagueId, async (tx) => {
        await tx.update(privateLeague).set({ name }).where(eq(privateLeague.id, leagueId))
      })
    },

    /** Any member: a league name that is not wanted gets a made-up one at once (ADR-0041 rules, ADR-0040). */
    async reportLeagueName(request: FastifyRequest, reply: FastifyReply, leagueId: string) {
      const playerId = await player(request, reply)
      await nameReportLimit(request, `player:${playerId}`)
      const [member] = await db()
        .select({ id: privateLeagueMember.id })
        .from(privateLeagueMember)
        .where(
          and(
            eq(privateLeagueMember.leagueId, leagueId),
            eq(privateLeagueMember.playerId, playerId),
          ),
        )
        .limit(1)
      if (!member) throw noLeague()
      await db()
        .update(privateLeague)
        .set({ name: newName() })
        .where(eq(privateLeague.id, leagueId))
    },
  }
}

export type PrivateLeagues = ReturnType<typeof createPrivateLeagues>

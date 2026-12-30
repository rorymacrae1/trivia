import { and, asc, eq, exists, gt, inArray, isNull } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Achievements } from '@t10/contracts'
import {
  ACHIEVEMENTS,
  achievementProgress,
  earnedAchievements,
  leagueAchievements,
  medalsFrom,
  type FinishedPlay,
  type LeagueWeekResult,
} from '@t10/domain'
import type { Clock } from '../../platform/clock'
import { isForeignKeyViolation, type Database, type Db } from '../../platform/db'
import { ProblemError } from '../../platform/problem'
import { player, type Identity } from '../identity'
import { leagueResults } from '../leagues'
import { finishedPlays, round } from '../rounds'
import { playerAchievement } from './tables'

/** Everything the rules read about a player. */
interface Past {
  plays: FinishedPlay[]
  weeks: LeagueWeekResult[]
  wins: number[]
}

async function pastOf(db: Db, playerId: string): Promise<Past> {
  const [plays, league] = await Promise.all([
    finishedPlays(db, playerId),
    leagueResults(db, playerId),
  ])
  return { plays, ...league }
}

/** Stores what has been earned and isn't stored yet, medal tiers too (ADR-0047). Safe to repeat, or run twice at once. */
async function store(db: Db, playerId: string, { plays, weeks, wins }: Past): Promise<string[]> {
  const earned: [string, number][] = [
    ...earnedAchievements(plays),
    ...leagueAchievements(weeks, wins),
    ...medalsFrom(plays, wins).earned,
  ]
  if (earned.length === 0) return []
  let rows: { id: string }[]
  try {
    rows = await db
      .insert(playerAchievement)
      .values(earned.map(([id, at]) => ({ playerId, achievementId: id, earnedAt: new Date(at) })))
      .onConflictDoNothing()
      .returning({ id: playerAchievement.achievementId })
  } catch (err) {
    // The player deleted their account since the rounds were read: nothing left to award.
    if (isForeignKeyViolation(err)) return []
    throw err
  }
  return rows.map((r) => r.id)
}

/** The award check (ADR-0045): everything the player has earned so far. Returns the new ones. */
export async function awardAchievements(db: Db, playerId: string): Promise<string[]> {
  return store(db, playerId, await pastOf(db, playerId))
}

/** The `achievements.award` job, after a finished round. */
export async function awardAfterRound(db: Db, roundId: string) {
  const [r] = await db.select({ playerId: round.playerId }).from(round).where(eq(round.id, roundId))
  if (!r) return { skipped: 'round not found' }
  return { awarded: (await awardAchievements(db, r.playerId)).length }
}

/** Players read at a time in `awardPastPlay`. */
const PLAYER_PAGE = 200

/**
 * The weekly `achievements.award_past` job: the award check for everyone with a finished round. Its first run after
 * the release awards past play, also for players who don't come back. Later ones pick up an achievement added since.
 */
export async function awardPastPlay(
  db: Db,
  pageSize = PLAYER_PAGE,
): Promise<{ players: number; awarded: number }> {
  let after: string | null = null
  let players = 0
  let awarded = 0
  for (;;) {
    const page: { id: string }[] = await db
      .select({ id: player.id })
      .from(player)
      .where(
        and(
          after === null ? undefined : gt(player.id, after),
          exists(
            db
              .select({ id: round.id })
              .from(round)
              .where(
                and(
                  eq(round.playerId, player.id),
                  eq(round.status, 'finished'),
                  eq(round.source, 'live'),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(player.id))
      .limit(pageSize)
    for (const { id } of page) awarded += (await awardAchievements(db, id)).length
    players += page.length
    const last = page.at(-1)
    if (!last || page.length < pageSize) return { players, awarded }
    after = last.id
  }
}

export interface AchievementsDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  /** ACHIEVEMENTS_ENABLED. Off: both routes answer 404 achievements_off. */
  enabled: boolean
}

export interface PlayerAchievements {
  /** GET /me/achievements. Runs the award check first, so results never wait for the job. Never creates a player. */
  view(request: FastifyRequest, reply: FastifyReply): Promise<Achievements>
  /** POST /me/achievements/seen. The first time counts. Without a session, or for an id not earned, does nothing. */
  markSeen(request: FastifyRequest, reply: FastifyReply, ids: readonly string[]): Promise<void>
}

const listOrder = new Map<string, number>(ACHIEVEMENTS.map((a, i) => [a.id, i]))

export function createAchievements({
  database,
  clock,
  identity,
  enabled,
}: AchievementsDeps): PlayerAchievements {
  const db = () => {
    if (!enabled) throw new ProblemError(404, 'achievements_off', 'Achievements are not available')
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  return {
    async view(request, reply) {
      const d = db()
      const session = await identity.currentSession(request, reply)
      if (!session)
        return { earned: [], progress: achievementProgress([]), medals: medalsFrom([]).counts }
      const past = await pastOf(d, session.playerId)
      await store(d, session.playerId, past)
      const rows = await d
        .select()
        .from(playerAchievement)
        .where(eq(playerAchievement.playerId, session.playerId))
      const order = (id: string) => listOrder.get(id) ?? ACHIEVEMENTS.length
      return {
        earned: rows
          .sort(
            (a, b) =>
              a.earnedAt.getTime() - b.earnedAt.getTime() ||
              order(a.achievementId) - order(b.achievementId),
          )
          .map((r) => ({
            id: r.achievementId,
            earnedAt: r.earnedAt.toISOString(),
            seen: r.seenAt !== null,
          })),
        progress: achievementProgress(past.plays),
        medals: medalsFrom(past.plays, past.wins).counts,
      }
    },

    async markSeen(request, reply, ids) {
      const d = db()
      const session = await identity.currentSession(request, reply)
      if (!session) return
      await d
        .update(playerAchievement)
        .set({ seenAt: new Date(clock.now()) })
        .where(
          and(
            eq(playerAchievement.playerId, session.playerId),
            inArray(playerAchievement.achievementId, [...ids]),
            isNull(playerAchievement.seenAt),
          ),
        )
    },
  }
}

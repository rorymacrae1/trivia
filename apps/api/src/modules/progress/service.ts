import { eq, sql } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { DailyToday, PlayerStats } from '@t10/contracts'
import {
  DIFFICULTIES,
  NO_STREAK,
  computeStats,
  computeStreakRecord,
  dailyKeyFromInstant,
  displayedStreak,
  nextDailyResetAt,
  type Difficulty,
  type StreakRecord,
} from '@t10/domain'
import type { Clock } from '../../platform/clock'
import type { Database } from '../../platform/db'
import { ProblemError } from '../../platform/problem'
import { dailyChallenge } from '../content'
import type { Identity } from '../identity'
import type { DailyAttempt, RoundFinaliser, RoundHistory, Rounds } from '../rounds'
import { dailyProgress, playerStreak } from './tables'

const isDifficulty = (d: string): d is Difficulty => (DIFFICULTIES as readonly string[]).includes(d)
const iso = (ms: number) => new Date(ms).toISOString()

/** The daily_progress columns of one difficulty. */
function progressColumns(difficulty: Difficulty, roundId: string, score: number) {
  switch (difficulty) {
    case 'easy':
      return { easyRoundId: roundId, easyScore: score }
    case 'medium':
      return { mediumRoundId: roundId, mediumScore: score }
    case 'hard':
      return { hardRoundId: roundId, hardScore: score }
  }
}

/**
 * ADR-0010 §5.2–§5.3, run inside the finishing transaction of every round. Only a live Daily round that
 * finished (any end reason) writes progress and moves the streak; Unlimited and abandoned rounds pass through.
 * Imported rounds are inserted finished and never reach a finaliser.
 */
export function dailyProgressFinaliser(clock: Clock): RoundFinaliser {
  return async (tx, f) => {
    if (f.mode !== 'daily' || f.status !== 'finished' || f.dailyDate === null) return
    if (!isDifficulty(f.difficulty)) return
    const at = new Date(clock.now())
    // Serialise this player's Daily finishes on the streak row before reading their dates: two rounds bound to
    // different dates can finish concurrently (23:59 and 00:01), and each must see the other's date.
    await tx
      .insert(playerStreak)
      .values({ playerId: f.playerId, ...NO_STREAK, updatedAt: at })
      .onConflictDoNothing()
    await tx
      .select({ playerId: playerStreak.playerId })
      .from(playerStreak)
      .where(eq(playerStreak.playerId, f.playerId))
      .for('update')

    const columns = progressColumns(f.difficulty, f.roundId, f.score)
    await tx
      .insert(dailyProgress)
      .values({
        playerId: f.playerId,
        dailyDate: f.dailyDate,
        ...columns,
        firstFinishedAt: f.finishedAt,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: [dailyProgress.playerId, dailyProgress.dailyDate],
        set: {
          ...columns,
          firstFinishedAt: sql`least(${dailyProgress.firstFinishedAt}, excluded.first_finished_at)`,
          updatedAt: at,
        },
      })

    // Order-independent recompute over every played date (ADR-0010 §6). O(days played) per Daily finish;
    // replace with a bounded walk if finalisation latency ever shows it.
    const days = await tx
      .select({ date: dailyProgress.dailyDate, played: dailyProgress.playedCount })
      .from(dailyProgress)
      .where(eq(dailyProgress.playerId, f.playerId))
    await tx
      .update(playerStreak)
      .set({ ...computeStreakRecord(days.map((d) => d.date)), updatedAt: at })
      .where(eq(playerStreak.playerId, f.playerId))
  }
}

export interface ProgressDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  rounds: Pick<Rounds, 'dailyAttempts'>
  history: Pick<RoundHistory, 'finishedResults'>
}

export interface Progress {
  /** GET /daily/today. A read: never creates a player. Finalises the player's overdue Daily rounds first. */
  today(request: FastifyRequest, reply: FastifyReply): Promise<DailyToday>
  /**
   * GET /me/stats: `computeStats` over every finished round (live and imported). Daily streak fields come from
   * live Daily dates only (daily_progress), so they agree with /daily/today. A read: never creates a player.
   */
  stats(request: FastifyRequest, reply: FastifyReply): Promise<PlayerStats>
}

export function createProgress({
  database,
  clock,
  identity,
  rounds,
  history,
}: ProgressDeps): Progress {
  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  async function streakOf(playerId: string): Promise<StreakRecord> {
    const [row] = await db()
      .select()
      .from(playerStreak)
      .where(eq(playerStreak.playerId, playerId))
      .limit(1)
    return row ?? NO_STREAK
  }

  async function today(request: FastifyRequest, reply: FastifyReply): Promise<DailyToday> {
    const now = clock.now()
    const dateKey = dailyKeyFromInstant(now)
    const session = await identity.currentSession(request, reply)
    const published = new Set(
      (
        await db()
          .select({ difficulty: dailyChallenge.difficulty })
          .from(dailyChallenge)
          .where(eq(dailyChallenge.dailyDate, dateKey))
      ).map((r) => r.difficulty),
    )
    const attempts: DailyAttempt[] = session
      ? await rounds.dailyAttempts(session.playerId, dateKey)
      : []
    // Read after dailyAttempts: finalising an overdue round may have just moved the streak.
    const streak = session ? await streakOf(session.playerId) : NO_STREAK
    const status = (d: Difficulty) => {
      const a = attempts.find((x) => x.difficulty === d)
      return {
        published: published.has(d),
        status: a?.status ?? ('not-played' as const),
        roundId: a?.roundId ?? null,
        score: a?.score ?? null,
      }
    }
    return {
      dateKey,
      serverNow: iso(now),
      nextResetAt: iso(nextDailyResetAt(now)),
      difficulties: { easy: status('easy'), medium: status('medium'), hard: status('hard') },
      streak: { current: displayedStreak(streak, dateKey), longest: streak.longestLength },
    }
  }

  async function stats(request: FastifyRequest, reply: FastifyReply): Promise<PlayerStats> {
    const dateKey = dailyKeyFromInstant(clock.now())
    const session = await identity.currentSession(request, reply)
    if (!session) return { dateKey, ...computeStats([], dateKey), dailiesCompleted: 0 }
    const { results, categoryOf } = await history.finishedResults(session.playerId)
    const days = await db()
      .select({ date: dailyProgress.dailyDate, played: dailyProgress.playedCount })
      .from(dailyProgress)
      .where(eq(dailyProgress.playerId, session.playerId))
    return {
      dateKey,
      ...computeStats(
        results,
        dateKey,
        categoryOf,
        days.map((d) => d.date),
      ),
      dailiesCompleted: days.filter((d) => d.played === DIFFICULTIES.length).length,
    }
  }

  return { today, stats }
}

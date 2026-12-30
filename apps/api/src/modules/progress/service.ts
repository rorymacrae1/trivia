import { and, asc, desc, eq, gt, inArray, lte, sql } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type {
  CatchUp,
  DailyToday,
  DayReveal,
  DayRevealQuery,
  DistributionQuery,
  PercentileHistory,
  PlayerStats,
  ScoreDistribution,
} from '@t10/contracts'
import {
  DIFFICULTIES,
  DISTRIBUTION_MAX,
  MIN_COHORT,
  NO_STREAK,
  placeScore,
  revealPicks,
  visibleBuckets,
  computeStats,
  computeStreakRecord,
  addDays,
  catchUpDates,
  dailyKeyFromInstant,
  displayedStreak,
  nextDailyResetAt,
  restedYesterday,
  type Difficulty,
  type StreakRecord,
} from '@t10/domain'
import type { Clock } from '../../platform/clock'
import type { Database, Db } from '../../platform/db'
import { ProblemError } from '../../platform/problem'
import { dailyChallenge, dailyChallengeQuestion, questionAnswer, questionVersion } from '../content'
import type { Identity } from '../identity'
import {
  answerTallies,
  type DailyAttempt,
  type RoundFinaliser,
  type RoundHistory,
  type Rounds,
} from '../rounds'
import { dailyProgress, dailyScoreBucket, playerStreak } from './tables'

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

type Writer = Pick<Db, 'insert'>

async function bumpBucket(tx: Writer, dailyDate: string, difficulty: string, score: number) {
  await tx
    .insert(dailyScoreBucket)
    .values({ dailyDate, difficulty, score, players: 1 })
    .onConflictDoUpdate({
      target: [dailyScoreBucket.dailyDate, dailyScoreBucket.difficulty, dailyScoreBucket.score],
      set: { players: sql`${dailyScoreBucket.players} + 1` },
    })
}

/** Days after a Daily date from which its counts are final (ADR-0017 §6): a round started at 23:59 still counts to it. */
export const BUCKETS_FINAL_AFTER_DAYS = 2
/** How many final days the reconcile job re-derives each run. */
const RECONCILE_DAYS = 5
/** How many final days the percentile history returns. */
const PERCENTILE_DAYS = 30

/**
 * ADR-0017 §5: re-derives the final days' counts from daily_progress and corrects any difference. Only final
 * days are touched, so no finishing round can race the read. Returns how many buckets differed (expected 0).
 */
export async function reconcileScoreBuckets(
  db: Db,
  now: number,
): Promise<{ drift: number; days: number }> {
  const newest = addDays(dailyKeyFromInstant(now), -BUCKETS_FINAL_AFTER_DAYS)
  const dates = Array.from({ length: RECONCILE_DAYS }, (_, i) => addDays(newest, -i))
  const list = sql.join(
    dates.map((d) => sql`${d}::date`),
    sql`, `,
  )
  const res = await db.execute<{ fixed: number }>(sql`
    with truth as (
      select daily_date, 'easy' as difficulty, easy_score as score from daily_progress where easy_score is not null
      union all select daily_date, 'medium', medium_score from daily_progress where medium_score is not null
      union all select daily_date, 'hard', hard_score from daily_progress where hard_score is not null
      union all select daily_date, 'combined', total_score from daily_progress where played_count = 3
    ),
    counted as (
      select daily_date, difficulty, score, count(*)::int as players from truth
      where daily_date in (${list}) group by 1, 2, 3
    ),
    diff as (
      select coalesce(c.daily_date, b.daily_date) as daily_date, coalesce(c.difficulty, b.difficulty) as difficulty,
             coalesce(c.score, b.score) as score, coalesce(c.players, 0) as players
      from counted c
      full join (select * from daily_score_bucket where daily_date in (${list})) b
        on b.daily_date = c.daily_date and b.difficulty = c.difficulty and b.score = c.score
      where coalesce(c.players, 0) is distinct from coalesce(b.players, 0)
    ),
    fixed as (
      insert into daily_score_bucket (daily_date, difficulty, score, players)
      select daily_date, difficulty, score, players from diff
      on conflict (daily_date, difficulty, score) do update set players = excluded.players
      returning 1
    )
    select count(*)::int as fixed from fixed`)
  return { drift: res.rows[0]?.fixed ?? 0, days: dates.length }
}

/** Players per transaction in `reconcileStreaks`. */
const STREAK_BATCH = 200

/**
 * ADR-0044: re-derives every stored streak from daily_progress and corrects any difference. It brings rows written
 * under an earlier rule up to date and heals drift. Each batch holds its streak rows' locks, the same ones a
 * finishing Daily takes, so no round can land in between. Returns how many streaks differed.
 */
export async function reconcileStreaks(
  db: Db,
  now: number,
): Promise<{ streaksFixed: number; players: number }> {
  let after: string | null = null
  let streaksFixed = 0
  let players = 0
  for (;;) {
    const last: string | undefined = await db.transaction(async (tx) => {
      const stored = await tx
        .select()
        .from(playerStreak)
        .where(after === null ? undefined : gt(playerStreak.playerId, after))
        .orderBy(asc(playerStreak.playerId))
        .limit(STREAK_BATCH)
        .for('update')
      if (stored.length === 0) return undefined
      const rows = await tx
        .select({ playerId: dailyProgress.playerId, date: dailyProgress.dailyDate })
        .from(dailyProgress)
        .where(
          inArray(
            dailyProgress.playerId,
            stored.map((s) => s.playerId),
          ),
        )
      const dates = new Map<string, string[]>()
      for (const r of rows) dates.set(r.playerId, [...(dates.get(r.playerId) ?? []), r.date])
      for (const s of stored) {
        const right = computeStreakRecord(dates.get(s.playerId) ?? [])
        const same = (Object.keys(right) as (keyof StreakRecord)[]).every((k) => right[k] === s[k])
        if (same) continue
        await tx
          .update(playerStreak)
          .set({ ...right, updatedAt: new Date(now) })
          .where(eq(playerStreak.playerId, s.playerId))
        streaksFixed++
      }
      players += stored.length
      return stored.at(-1)?.playerId
    })
    if (last === undefined) return { streaksFixed, players }
    after = last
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
    const [progress] = await tx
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
      .returning({ played: dailyProgress.playedCount, total: dailyProgress.totalScore })

    // ADR-0017 §5: the score distribution, in the same transaction so it cannot drift from the round. A round
    // finishes once, so each difficulty counts once; `combined` counts when the third difficulty lands.
    await bumpBucket(tx, f.dailyDate, f.difficulty, f.score)
    if (progress?.played === 3) await bumpBucket(tx, f.dailyDate, 'combined', progress.total)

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
  /** Finishers needed before the curve shows (ADR-0017 §10). Production is always MIN_COHORT. */
  minCohort?: number
}

export interface Progress {
  /** GET /daily/today. A read: never creates a player. Finalises the player's overdue Daily rounds first. */
  today(request: FastifyRequest, reply: FastifyReply): Promise<DailyToday>
  /**
   * GET /daily/catch-up (ADR-0029): the last few published Dailies and the player's attempt at each level. A read:
   * never creates a player.
   */
  catchUp(request: FastifyRequest, reply: FastifyReply): Promise<CatchUp>
  /**
   * GET /me/stats: `computeStats` over every finished round (live and imported). Daily streak fields come from
   * live Daily dates only (daily_progress), so they agree with /daily/today. A read: never creates a player.
   */
  stats(request: FastifyRequest, reply: FastifyReply): Promise<PlayerStats>
  /**
   * GET /daily/distribution (ADR-0017). Counts for the viewer's cohort and their own placement, only once they
   * have finished that difficulty. A read: never creates a player. 400 `future_date`.
   */
  distribution(
    request: FastifyRequest,
    reply: FastifyReply,
    query: DistributionQuery,
  ): Promise<ScoreDistribution>
  /**
   * GET /daily/reveal (ADR-0026): the most and fewest found answer of each question of a closed Daily, for a player
   * who finished that difficulty on the day. Hidden (nulls) otherwise and below the minimum cohort. Never creates a
   * player.
   */
  reveal(request: FastifyRequest, reply: FastifyReply, query: DayRevealQuery): Promise<DayReveal>
  /** GET /me/percentiles (ADR-0017 §9): the player's combined placement on their final days. Never creates a player. */
  percentiles(request: FastifyRequest, reply: FastifyReply): Promise<PercentileHistory>
}

function difficultiesOf(published: ReadonlySet<string>, attempts: readonly DailyAttempt[]) {
  const status = (d: Difficulty) => {
    const a = attempts.find((x) => x.difficulty === d)
    return {
      published: published.has(d),
      status: a?.status ?? ('not-played' as const),
      roundId: a?.roundId ?? null,
      score: a?.score ?? null,
    }
  }
  return { easy: status('easy'), medium: status('medium'), hard: status('hard') }
}

export function createProgress({
  database,
  clock,
  identity,
  rounds,
  history,
  minCohort = MIN_COHORT,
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
    return {
      dateKey,
      serverNow: iso(now),
      nextResetAt: iso(nextDailyResetAt(now)),
      difficulties: difficultiesOf(published, attempts),
      streak: {
        current: displayedStreak(streak, dateKey),
        longest: streak.longestLength,
        rested: restedYesterday(streak, dateKey),
      },
    }
  }

  async function catchUp(request: FastifyRequest, reply: FastifyReply): Promise<CatchUp> {
    const dates = catchUpDates(dailyKeyFromInstant(clock.now()))
    const session = await identity.currentSession(request, reply)
    const published = await db()
      .select({ date: dailyChallenge.dailyDate, difficulty: dailyChallenge.difficulty })
      .from(dailyChallenge)
      .where(inArray(dailyChallenge.dailyDate, dates))
    const days: CatchUp['days'] = []
    for (const dateKey of dates) {
      const out = new Set(published.filter((p) => p.date === dateKey).map((p) => p.difficulty))
      if (out.size === 0) continue
      const attempts = session ? await rounds.dailyAttempts(session.playerId, dateKey) : []
      days.push({ dateKey, difficulties: difficultiesOf(out, attempts) })
    }
    return { days }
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

  async function distribution(
    request: FastifyRequest,
    reply: FastifyReply,
    query: DistributionQuery,
  ): Promise<ScoreDistribution> {
    const todayKey = dailyKeyFromInstant(clock.now())
    const date = query.date ?? todayKey
    if (date > todayKey) {
      throw new ProblemError(400, 'future_date', 'Future date', 'That Daily has not happened yet.')
    }
    const { difficulty } = query
    const max = DISTRIBUTION_MAX[difficulty]
    const hidden = { date, difficulty, max, minCohort, cohort: null, buckets: null, you: null }
    const session = await identity.currentSession(request, reply)
    if (!session) return hidden
    // Finalise this player's overdue rounds for the date first, like /daily/today: a timed-out round counts.
    await rounds.dailyAttempts(session.playerId, date)
    const [progress] = await db()
      .select()
      .from(dailyProgress)
      .where(and(eq(dailyProgress.playerId, session.playerId), eq(dailyProgress.dailyDate, date)))
      .limit(1)
    const score = !progress
      ? null
      : difficulty === 'combined'
        ? progress.playedCount === DIFFICULTIES.length
          ? progress.totalScore
          : null
        : progress[`${difficulty}Score`]
    if (score === null) return hidden

    const rows = await db()
      .select({ score: dailyScoreBucket.score, players: dailyScoreBucket.players })
      .from(dailyScoreBucket)
      .where(and(eq(dailyScoreBucket.dailyDate, date), eq(dailyScoreBucket.difficulty, difficulty)))
    const counts = Array.from({ length: max + 1 }, () => 0)
    for (const r of rows) if (r.score <= max) counts[r.score] = r.players
    const placed = placeScore(counts, score, minCohort)
    const buckets = visibleBuckets(counts, minCohort)
    return {
      date,
      difficulty,
      max,
      minCohort,
      cohort: buckets ? placed.cohort : null,
      buckets,
      you: {
        score,
        beatPercent: placed.beatPercent,
        topPercent: placed.topPercent,
        detail: placed.detail,
      },
    }
  }

  async function percentiles(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<PercentileHistory> {
    const session = await identity.currentSession(request, reply)
    if (!session) return { days: [] }
    const newest = addDays(dailyKeyFromInstant(clock.now()), -BUCKETS_FINAL_AFTER_DAYS)
    const played = await db()
      .select({ date: dailyProgress.dailyDate, score: dailyProgress.totalScore })
      .from(dailyProgress)
      .where(
        and(
          eq(dailyProgress.playerId, session.playerId),
          eq(dailyProgress.playedCount, DIFFICULTIES.length),
          lte(dailyProgress.dailyDate, newest),
        ),
      )
      .orderBy(desc(dailyProgress.dailyDate))
      .limit(PERCENTILE_DAYS)
    if (played.length === 0) return { days: [] }
    const rows = await db()
      .select({
        date: dailyScoreBucket.dailyDate,
        score: dailyScoreBucket.score,
        players: dailyScoreBucket.players,
      })
      .from(dailyScoreBucket)
      .where(
        and(
          eq(dailyScoreBucket.difficulty, 'combined'),
          inArray(
            dailyScoreBucket.dailyDate,
            played.map((d) => d.date),
          ),
        ),
      )
    const max = DISTRIBUTION_MAX.combined
    const counts = new Map<string, number[]>()
    for (const r of rows) {
      const c = counts.get(r.date) ?? Array.from({ length: max + 1 }, () => 0)
      if (r.score <= max) c[r.score] = r.players
      counts.set(r.date, c)
    }
    return {
      days: played.map(({ date, score }) => {
        const placed = placeScore(
          counts.get(date) ?? Array.from({ length: max + 1 }, () => 0),
          score,
          minCohort,
        )
        return {
          date,
          score,
          beatPercent: placed.beatPercent,
          topPercent: placed.topPercent,
          detail: placed.detail,
        }
      }),
    }
  }

  async function reveal(
    request: FastifyRequest,
    reply: FastifyReply,
    query: DayRevealQuery,
  ): Promise<DayReveal> {
    const { date, difficulty } = query
    const hidden: DayReveal = { date, difficulty, minCohort, players: null, questions: null }
    // Only a day that is over: its counts no longer move, and nobody is still playing it.
    if (date >= dailyKeyFromInstant(clock.now())) return hidden
    const session = await identity.currentSession(request, reply)
    if (!session) return hidden
    const [progress] = await db()
      .select()
      .from(dailyProgress)
      .where(and(eq(dailyProgress.playerId, session.playerId), eq(dailyProgress.dailyDate, date)))
      .limit(1)
    if (!progress || progress[`${difficulty}Score`] === null) return hidden

    const tallies = await answerTallies(db(), date, difficulty)
    const players = Math.max(0, ...tallies.map((t) => t.players))
    if (players < minCohort) return hidden

    const order = await db()
      .select({
        position: dailyChallengeQuestion.position,
        questionId: dailyChallengeQuestion.questionId,
        contentVersion: dailyChallengeQuestion.contentVersion,
        prompt: questionVersion.prompt,
      })
      .from(dailyChallengeQuestion)
      .innerJoin(
        questionVersion,
        and(
          eq(questionVersion.questionId, dailyChallengeQuestion.questionId),
          eq(questionVersion.contentVersion, dailyChallengeQuestion.contentVersion),
        ),
      )
      .where(
        and(
          eq(dailyChallengeQuestion.dailyDate, date),
          eq(dailyChallengeQuestion.difficulty, difficulty),
        ),
      )
      .orderBy(dailyChallengeQuestion.position)
    const names = await db()
      .select({
        questionId: questionAnswer.questionId,
        contentVersion: questionAnswer.contentVersion,
        rank: questionAnswer.rank,
        canonical: questionAnswer.canonical,
      })
      .from(questionAnswer)
      .where(
        and(
          inArray(
            questionAnswer.questionId,
            order.map((q) => q.questionId),
          ),
          lte(questionAnswer.rank, 10),
        ),
      )
    const nameOf = (q: { questionId: string; contentVersion: number }, rank: number) =>
      names.find(
        (n) =>
          n.questionId === q.questionId && n.contentVersion === q.contentVersion && n.rank === rank,
      )?.canonical ?? `#${rank}`

    const questions = order.map((q) => {
      const t = tallies.find(
        (x) => x.questionId === q.questionId && x.contentVersion === q.contentVersion,
      )
      const picks = revealPicks(t?.players ?? 0, t?.hits ?? new Map())
      const out = (p: { rank: number; percent: number }) => ({
        rank: p.rank,
        canonical: nameOf(q, p.rank),
        percent: p.percent,
      })
      return {
        position: q.position,
        prompt: q.prompt,
        most: picks.most ? out(picks.most) : null,
        least: out(picks.least),
      }
    })
    return { date, difficulty, minCohort, players, questions }
  }

  return { today, catchUp, stats, distribution, reveal, percentiles }
}

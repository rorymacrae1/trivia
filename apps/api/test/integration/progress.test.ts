import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import {
  CatchUp,
  CategoriesResponse,
  DailyToday,
  MeResponse,
  PercentileHistory,
  RoundView,
  DayReveal,
  ScoreDistribution,
} from '@t10/contracts'
import { START_WAIT_MAX_MS } from '@t10/domain'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { MAIN, OTHER, seedRoundContent, template } from './fixtures'

const templateUrl = inject('databaseUrl')

const TODAY = '2026-12-09'
const T0 = Date.parse(`${TODAY}T10:00:00Z`)
const WEEK = 7 * 86_400_000
const GRACE = 2000
const EASY_MS = 180_000
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
// BST starts 2027-03-28 at 01:00 UTC: London midnight is 00:00 UTC before it and 23:00 UTC after.
const DST_DATES = ['2027-03-27', '2027-03-28', '2027-03-29']
const DATES = ['2026-12-10', '2026-12-11', '2026-12-13', ...DST_DATES]

const rank = (n: number) => template.answers.find((a) => a.rank === n)?.canonical ?? ''
/** Noon UTC is the same London date in winter and summer. */
const noon = (date: string) => Date.parse(`${date}T12:00:00Z`)

describe.skipIf(templateUrl === null)(
  'progress: Daily progress, streaks, today (Postgres, as t10_app)',
  () => {
    let dbName: string
    let role: string
    let owner: pg.Client
    let ownerDb: Database
    let appUrl: string
    let now = T0
    const apps: FastifyInstance[] = []

    const withDb = (db: string) => {
      const u = new URL(templateUrl ?? '')
      u.pathname = `/${db}`
      return u
    }

    beforeAll(async () => {
      const suffix = randomUUID().replaceAll('-', '')
      dbName = `progress_${suffix}`
      role = `t10_app_pg_${suffix.slice(0, 12)}`
      const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
      await admin.connect()
      await admin.query(
        `create database ${dbName} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
      )
      await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
      await admin.end()
      const ownerUrl = withDb(dbName)
      owner = new pg.Client({ connectionString: ownerUrl.toString() })
      await owner.connect()
      // round_action partitions around every date the tests play on.
      await owner.query('select t10_create_round_action_partitions($1, 3)', [new Date(T0 - WEEK)])
      await owner.query('select t10_create_round_action_partitions($1, 2)', [
        new Date(noon('2027-03-27') - WEEK),
      ])
      ownerDb = createDatabase({ url: ownerUrl.toString(), poolMax: 2 })
      await seedRoundContent(ownerDb.db, TODAY, DATES)
      ownerUrl.username = role
      ownerUrl.password = 'it-only'
      appUrl = ownerUrl.toString()
    })

    afterEach(async () => {
      await Promise.all(apps.splice(0).map((a) => a.close()))
      await owner.query('truncate player cascade')
      await owner.query('truncate job, job_schedule, daily_score_bucket')
      now = T0
    })

    afterAll(async () => {
      await ownerDb.pool.end()
      await owner.end()
      const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
      await admin.connect()
      await admin.query(`drop database ${dbName} with (force)`)
      await admin.query(`drop role ${role}`)
      await admin.end()
    })

    async function make(extra: Record<string, string> = {}): Promise<FastifyInstance> {
      const app = await buildApp({
        config: loadConfig({
          ...extra,
          NODE_ENV: 'test',
          DATABASE_URL: appUrl,
          SESSION_TOKEN_PEPPER: PEPPER,
          SUBMIT_GRACE_MS: String(GRACE),
          ROUND_SWEEP_INTERVAL_MS: '0',
          JOB_POLL_INTERVAL_MS: '0',
        }),
        clock: { now: () => now },
        logger: false,
      })
      apps.push(app)
      return app
    }

    const cookies = (token?: string) => (token ? { cookies: { [SESSION_COOKIE]: token } } : {})
    const post = (app: FastifyInstance, url: string, body: unknown, token?: string) =>
      app.inject({
        method: 'POST',
        url,
        headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': randomUUID() },
        payload: JSON.stringify(body),
        ...cookies(token),
      })
    const act = (app: FastifyInstance, id: string, body: unknown, token: string) =>
      post(app, `/api/v1/rounds/${id}/actions`, body, token)

    async function guest(app: FastifyInstance): Promise<{ playerId: string; token: string }> {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/me/profile',
        headers: JSON_SAME_ORIGIN,
        payload: JSON.stringify({ avatarId: 'default' }),
      })
      expect(res.statusCode).toBe(200)
      const token =
        /^__Host-t10_sid=([A-Za-z0-9_-]{43});/.exec(String(res.headers['set-cookie']))?.[1] ?? ''
      return { playerId: MeResponse.parse(res.json()).playerId, token }
    }

    async function start(app: FastifyInstance, token: string, body: unknown): Promise<RoundView> {
      const res = await post(app, '/api/v1/rounds', body, token)
      expect(res.statusCode).toBe(201)
      return RoundView.parse(res.json())
    }

    /** Starts the Daily `difficulty` at the current clock, optionally scores rank `points` first, then FINISHes. */
    async function playDaily(
      app: FastifyInstance,
      token: string,
      difficulty = 'easy',
      points?: number,
    ): Promise<RoundView> {
      const v = await start(app, token, { mode: 'daily', difficulty })
      if (points !== undefined) {
        const res = await act(
          app,
          v.roundId,
          { type: 'SUBMIT', position: 0, text: rank(points) },
          token,
        )
        expect(res.statusCode).toBe(200)
      }
      const done = await act(app, v.roundId, { type: 'FINISH' }, token)
      expect(done.statusCode).toBe(200)
      return RoundView.parse(done.json())
    }

    async function today(app: FastifyInstance, token?: string): Promise<DailyToday> {
      const res = await app.inject({ method: 'GET', url: '/api/v1/daily/today', ...cookies(token) })
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      return DailyToday.parse(res.json())
    }

    async function streakRow(playerId: string) {
      const { rows } = await owner.query(
        `select current_length, current_end_date::text, longest_length, longest_end_date::text
       from player_streak where player_id = $1`,
        [playerId],
      )
      return rows[0]
    }

    const count = async (table: string) =>
      (await owner.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n

    it('a finished Daily writes progress: unplayed difficulties stay null, a played 0 is 0', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const easy = await playDaily(app, token, 'easy', 5)
      const medium = await playDaily(app, token, 'medium')
      expect([easy.score, medium.score]).toEqual([5, 0])

      const { rows } = await owner.query(
        `select daily_date::text, easy_score, medium_score, hard_score, easy_round_id, hard_round_id,
              played_count, total_score from daily_progress where player_id = $1`,
        [playerId],
      )
      expect(rows).toEqual([
        {
          daily_date: TODAY,
          easy_score: 5,
          medium_score: 0,
          hard_score: null,
          easy_round_id: easy.roundId,
          hard_round_id: null,
          played_count: 2,
          total_score: 5,
        },
      ])

      const t = await today(app, token)
      expect(t).toMatchObject({
        dateKey: TODAY,
        serverNow: new Date(T0).toISOString(),
        nextResetAt: '2026-12-10T00:00:00.000Z',
        difficulties: {
          easy: { published: true, status: 'finished', roundId: easy.roundId, score: 5 },
          medium: { published: true, status: 'finished', roundId: medium.roundId, score: 0 },
          hard: { published: true, status: 'not-played', roundId: null, score: null },
        },
        streak: { current: 1, longest: 1, rested: false },
      })
    })

    const buckets = async () =>
      (
        await owner.query<{ d: string; difficulty: string; score: number; players: number }>(
          `select daily_date::text as d, difficulty, score, players from daily_score_bucket
         order by daily_date, difficulty, score`,
        )
      ).rows

    it('score buckets (ADR-0017): each difficulty counts once, combined only when the third lands, Unlimited never', async () => {
      const app = await make()
      const a = await guest(app)
      const b = await guest(app)
      const easyA = await playDaily(app, a.token, 'easy', 5)
      expect(await buckets()).toEqual([
        { d: TODAY, difficulty: 'easy', score: easyA.score, players: 1 },
      ])
      const mediumA = await playDaily(app, a.token, 'medium', 3)
      expect((await buckets()).some((r) => r.difficulty === 'combined')).toBe(false)
      const hardA = await playDaily(app, a.token, 'hard')
      const easyB = await playDaily(app, b.token, 'easy', 5)
      const unl = await start(app, b.token, {
        mode: 'unlimited',
        difficulty: 'easy',
        categories: [MAIN],
        relaxed: false,
      })
      expect((await act(app, unl.roundId, { type: 'FINISH' }, b.token)).statusCode).toBe(200)
      const combined = easyA.score + mediumA.score + hardA.score

      const rows = await buckets()
      expect(rows.find((r) => r.difficulty === 'easy' && r.score === easyA.score)?.players).toBe(
        easyB.score === easyA.score ? 2 : 1,
      )
      expect(rows.filter((r) => r.difficulty === 'combined')).toEqual([
        { d: TODAY, difficulty: 'combined', score: combined, players: 1 },
      ])
      // 3 difficulties for A + 1 for B, plus the combined row: nothing from the Unlimited round.
      expect(rows.reduce((n, r) => n + (r.difficulty === 'combined' ? 0 : r.players), 0)).toBe(4)
      expect(await count('daily_score_bucket')).toBe(rows.length)
    })

    it('the reconcile job corrects drift on final days as t10_app and leaves newer days alone', async () => {
      const app = await make()
      const a = await guest(app)
      const easy = await playDaily(app, a.token, 'easy', 5)
      await owner.query(
        `update daily_score_bucket set players = players + 7 where difficulty = 'easy'`,
      )
      await owner.query(
        `insert into daily_score_bucket values ($1, 'hard', 59, 3), ('2026-12-12', 'easy', 10, 9)`,
        [TODAY],
      )
      // TODAY is final two days later; 2026-12-12 is not final yet at that point.
      now = T0 + 3 * 86_400_000
      await app.jobs.schedulePeriodic()
      await app.jobs.runDue()
      expect(await buckets()).toEqual([
        { d: TODAY, difficulty: 'easy', score: easy.score, players: 1 },
        { d: TODAY, difficulty: 'hard', score: 59, players: 0 },
        { d: '2026-12-12', difficulty: 'easy', score: 10, players: 9 },
      ])
    })

    it('the reconcile job re-derives streaks stored under an older rule, as t10_app (ADR-0044)', async () => {
      const app = await make()
      const a = await guest(app)
      const b = await guest(app)
      for (const date of [TODAY, '2026-12-11']) {
        now = noon(date)
        await playDaily(app, a.token)
      }
      await playDaily(app, b.token)
      const right = await streakRow(b.playerId)
      await owner.query(
        `update player_streak set current_length = 1, current_rest_date = null, longest_length = 1
         where player_id = $1`,
        [a.playerId],
      )
      now = noon('2026-12-12')
      await app.jobs.schedulePeriodic()
      while ((await app.jobs.runDue()).claimed > 0);
      expect(await streakRow(a.playerId)).toEqual({
        current_length: 2,
        current_end_date: '2026-12-11',
        longest_length: 2,
        longest_end_date: '2026-12-11',
      })
      expect(await streakRow(b.playerId)).toEqual(right)
      expect((await today(app, a.token)).streak).toEqual({ current: 2, longest: 2, rested: false })
    })

    const distribution = (app: FastifyInstance, query: string, token?: string) =>
      app.inject({ method: 'GET', url: `/api/v1/daily/distribution?${query}`, ...cookies(token) })

    it('GET /daily/distribution (ADR-0017): hidden until the viewer has finished, never a player, never the future', async () => {
      const app = await make()
      const anon = await distribution(app, 'difficulty=easy')
      expect(anon.statusCode).toBe(200)
      expect(anon.headers['cache-control']).toBe('no-store')
      expect(ScoreDistribution.parse(anon.json())).toEqual({
        date: TODAY,
        difficulty: 'easy',
        max: 60,
        minCohort: 50,
        cohort: null,
        buckets: null,
        you: null,
      })
      expect(await count('player')).toBe(0)

      const a = await guest(app)
      const unplayed = ScoreDistribution.parse(
        (await distribution(app, 'difficulty=hard', a.token)).json(),
      )
      expect([unplayed.buckets, unplayed.you]).toEqual([null, null])
      const future = await distribution(app, 'difficulty=easy&date=2026-12-10', a.token)
      expect(future.statusCode).toBe(400)
      expect(future.json()).toMatchObject({ type: expect.stringContaining('future_date') })
      expect((await distribution(app, 'difficulty=nope', a.token)).statusCode).toBe(400)
    })

    it('below 50 finishers the viewer sees their score only; at 50 or more, the counts and a banded percentile', async () => {
      const app = await make()
      const a = await guest(app)
      const easy = await playDaily(app, a.token, 'easy', 5)
      expect(easy.score).toBeGreaterThan(0)
      const small = ScoreDistribution.parse(
        (await distribution(app, 'difficulty=easy', a.token)).json(),
      )
      expect(small).toMatchObject({
        cohort: null,
        buckets: null,
        you: { score: easy.score, beatPercent: null, topPercent: null, detail: 'none' },
      })

      // 59 other finishers on score 0: the cohort is 60, so the percentile is banded.
      await owner.query(`insert into daily_score_bucket values ($1, 'easy', 0, 59)`, [TODAY])
      const big = ScoreDistribution.parse(
        (await distribution(app, 'difficulty=easy', a.token)).json(),
      )
      expect(big.cohort).toBe(60)
      expect(big.buckets).toHaveLength(61)
      expect(big.buckets?.[0]).toBe(59)
      expect(big.buckets?.[easy.score]).toBe(1)
      expect(big.you).toEqual({
        score: easy.score,
        beatPercent: 95,
        topPercent: 5,
        detail: 'banded',
      })
    })

    it('a lowered minimum (staging, ADR-0017 §10) shows the curve from that many finishers, and says so', async () => {
      const app = await make({ DISTRIBUTION_MIN_COHORT: '3' })
      const a = await guest(app)
      const easy = await playDaily(app, a.token, 'easy', 5)
      const alone = ScoreDistribution.parse(
        (await distribution(app, 'difficulty=easy', a.token)).json(),
      )
      expect(alone).toMatchObject({ minCohort: 3, cohort: null, buckets: null })
      expect(alone.you).toMatchObject({ score: easy.score, detail: 'none' })
      // Two more finishers on score 0: the cohort is 3.
      await owner.query(`insert into daily_score_bucket values ($1, 'easy', 0, 2)`, [TODAY])
      const three = ScoreDistribution.parse(
        (await distribution(app, 'difficulty=easy', a.token)).json(),
      )
      expect(three).toMatchObject({ minCohort: 3, cohort: 3 })
      expect(three.buckets?.[0]).toBe(2)
      expect(three.you?.detail).toBe('banded')
    })

    it('GET /daily/reveal (ADR-0026): the most and fewest found answers of a closed day, for its players only', async () => {
      const app = await make({ DISTRIBUTION_MIN_COHORT: '3' })
      const reveal = async (token?: string, q = `date=${TODAY}&difficulty=easy`) => {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/daily/reveal?${q}`,
          ...cookies(token),
        })
        expect(res.statusCode).toBe(200)
        expect(res.headers['cache-control']).toBe('no-store')
        return DayReveal.parse(res.json())
      }
      const [a, b, c, d] = [await guest(app), await guest(app), await guest(app), await guest(app)]
      await playDaily(app, a.token, 'easy', 5)
      await playDaily(app, b.token, 'easy', 5)
      await playDaily(app, c.token, 'easy', 2)
      await playDaily(app, d.token, 'medium', 2)
      // The day is still on: nothing, even for a player who finished.
      expect((await reveal(a.token)).questions).toBeNull()

      now = T0 + 86_400_000
      const seen = await reveal(a.token)
      expect(seen.players).toBe(3)
      const first = seen.questions?.[0]
      expect(first).toMatchObject({
        position: 0,
        most: { rank: 5, canonical: rank(5), percent: 67 },
        least: { rank: 1, canonical: rank(1), percent: 0 },
      })
      // Canonical answers only: what players typed is never in it.
      expect(JSON.stringify(seen)).not.toMatch(/"input"|playerId|roundId/)
      // Not for someone who didn't finish Easy that day, nor for nobody.
      expect((await reveal(d.token)).questions).toBeNull()
      expect((await reveal()).questions).toBeNull()
      // Below the minimum cohort: hidden too.
      const strict = await make()
      const res = await strict.inject({
        method: 'GET',
        url: `/api/v1/daily/reveal?date=${TODAY}&difficulty=easy`,
        ...cookies(a.token),
      })
      expect(DayReveal.parse(res.json())).toMatchObject({
        minCohort: 50,
        players: null,
        questions: null,
      })
    })

    it('combined appears only after all three difficulties, and a past date is readable', async () => {
      const app = await make()
      const a = await guest(app)
      await playDaily(app, a.token, 'easy', 5)
      await playDaily(app, a.token, 'medium', 3)
      const partial = ScoreDistribution.parse(
        (await distribution(app, 'difficulty=combined', a.token)).json(),
      )
      expect([partial.max, partial.you]).toEqual([180, null])
      const hard = await playDaily(app, a.token, 'hard')
      const { rows } = await owner.query<{ total_score: number }>(
        'select total_score from daily_progress where player_id = $1',
        [(await owner.query<{ id: string }>('select id from player')).rows[0]?.id],
      )
      const full = ScoreDistribution.parse(
        (await distribution(app, 'difficulty=combined', a.token)).json(),
      )
      expect(full.you?.score).toBe(rows[0]?.total_score)
      expect(hard.score).toBeGreaterThanOrEqual(0)
      now = T0 + 2 * 86_400_000
      const past = await distribution(app, `difficulty=combined&date=${TODAY}`, a.token)
      expect(ScoreDistribution.parse(past.json()).you?.score).toBe(rows[0]?.total_score)
    })

    const percentiles = async (app: FastifyInstance, token?: string) => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/me/percentiles',
        ...cookies(token),
      })
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      return PercentileHistory.parse(res.json())
    }

    it('GET /me/percentiles (ADR-0017 §9): final days with all three finished, hidden below 50 finishers', async () => {
      const app = await make()
      expect(await percentiles(app)).toEqual({ days: [] })
      expect(await count('player')).toBe(0)

      const a = await guest(app)
      const easy = await playDaily(app, a.token, 'easy', 5)
      const medium = await playDaily(app, a.token, 'medium', 3)
      // Two of three: not listed, even once the day is final.
      now = T0 + 3 * 86_400_000
      expect(await percentiles(app, a.token)).toEqual({ days: [] })

      now = T0
      const hard = await playDaily(app, a.token, 'hard')
      const total = easy.score + medium.score + hard.score
      // Not final yet: the counts of a day two days old or less can still move.
      now = T0 + 86_400_000
      expect(await percentiles(app, a.token)).toEqual({ days: [] })

      now = T0 + 2 * 86_400_000
      expect(await percentiles(app, a.token)).toEqual({
        days: [{ date: TODAY, score: total, beatPercent: null, topPercent: null, detail: 'none' }],
      })

      // 79 others on combined score 0 (the viewer scored more): 80 finishers, banded.
      expect(total).toBeGreaterThan(0)
      await owner.query(
        `insert into daily_score_bucket values ($1, 'combined', 0, 79)
         on conflict (daily_date, difficulty, score) do update set players = daily_score_bucket.players + 79`,
        [TODAY],
      )
      const { days } = await percentiles(app, a.token)
      expect(days).toEqual([
        { date: TODAY, score: total, beatPercent: 95, topPercent: 5, detail: 'banded' },
      ])
    })

    const catchUp = async (app: FastifyInstance, token?: string) => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/daily/catch-up',
        ...cookies(token),
      })
      expect(res.statusCode).toBe(200)
      return CatchUp.parse(res.json()).days
    }

    it('catch-up (ADR-0029): published days only, one attempt each, and it changes no Daily record', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      await playDaily(app, token, 'easy', 5)
      now = noon('2026-12-11')
      expect((await catchUp(app)).map((d) => d.dateKey)).toEqual(['2026-12-10', TODAY])
      const before = [await streakRow(playerId), await buckets(), await count('daily_progress')]

      const body = { mode: 'catchup', date: '2026-12-10', difficulty: 'medium' }
      const v = await start(app, token, body)
      expect(v).toMatchObject({ mode: 'catchup', dateKey: '2026-12-10', timing: 'timed' })
      // Leaving and coming back resumes it.
      const again = await post(app, '/api/v1/rounds', body, token)
      expect(again.statusCode).toBe(200)
      expect(RoundView.parse(again.json()).roundId).toBe(v.roundId)
      expect((await catchUp(app, token))[0]?.difficulties.medium.status).toBe('playing')
      // Left running, it ends at its deadline and the attempt counts, like a Daily.
      await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(4) }, token)
      now += 3 * EASY_MS
      expect((await catchUp(app, token))[0]?.difficulties.medium).toMatchObject({
        status: 'finished',
        score: 4,
      })

      const refused = async (over: object) => {
        const res = await post(app, '/api/v1/rounds', { ...body, ...over }, token)
        return [res.statusCode, res.json<{ type: string }>().type]
      }
      expect(await refused({})).toEqual([409, 'daily_already_played'])
      expect(await refused({ date: TODAY, difficulty: 'easy' })).toEqual([
        409,
        'daily_already_played',
      ])
      for (const date of ['2026-12-11', '2026-12-07', '2026-12-13'])
        expect(await refused({ date })).toEqual([409, 'catch_up_closed'])
      expect(await refused({ date: '2026-12-08' })).toEqual([409, 'daily_not_published'])

      expect([await streakRow(playerId), await buckets(), await count('daily_progress')]).toEqual(
        before,
      )
      // Having caught up on it doesn't open that day's distribution (ADR-0017).
      const dist = await distribution(app, 'difficulty=medium&date=2026-12-10', token)
      expect(ScoreDistribution.parse(dist.json()).you).toBeNull()
    })

    it('GET /daily/today without a session: nothing played, streak 0, and no player is created', async () => {
      const app = await make()
      const t = await today(app)
      expect(t.difficulties.easy).toEqual({
        published: true,
        status: 'not-played',
        roundId: null,
        score: null,
      })
      expect(t.streak).toEqual({ current: 0, longest: 0, rested: false })
      expect(await count('player')).toBe(0)
    })

    it('an unpublished date reports published: false', async () => {
      const app = await make()
      now = noon('2026-12-12')
      const t = await today(app)
      expect(t.dateKey).toBe('2026-12-12')
      expect(Object.values(t.difficulties).map((d) => d.published)).toEqual([false, false, false])
    })

    it('a playing Daily shows as playing; once overdue, /daily/today finalises it (expired, counted)', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const v = await start(app, token, { mode: 'daily', difficulty: 'easy' })
      expect((await today(app, token)).difficulties.easy).toMatchObject({
        status: 'playing',
        roundId: v.roundId,
        score: null,
      })
      now = T0 + EASY_MS + START_WAIT_MAX_MS + GRACE + 1
      const t = await today(app, token)
      expect(t.difficulties.easy).toMatchObject({ status: 'finished', score: 0 })
      expect(t.streak.current).toBe(1)
      const { rows } = await owner.query('select status, end_reason from round where id = $1', [
        v.roundId,
      ])
      expect(rows).toEqual([{ status: 'finished', end_reason: 'expired' }])
      expect(await streakRow(playerId)).toMatchObject({ current_length: 1 })
    })

    it('Unlimited and abandoned rounds never write progress or a streak', async () => {
      const app = await make()
      const { token } = await guest(app)
      const body = { mode: 'unlimited', difficulty: 'easy', categories: [MAIN], relaxed: false }
      const u = await start(app, token, body)
      await act(app, u.roundId, { type: 'FINISH' }, token)
      await start(app, token, body)
      now = T0 + EASY_MS + START_WAIT_MAX_MS + GRACE + 1
      expect(await app.rounds.sweep()).toBe(1)
      expect(await count('daily_progress')).toBe(0)
      expect(await count('player_streak')).toBe(0)
    })

    it('streak: consecutive dates, a covered day, a two-day gap, and the display rule (alive until the end of the next day)', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      for (const date of [TODAY, '2026-12-10', '2026-12-11']) {
        now = noon(date)
        await playDaily(app, token)
      }
      expect(await streakRow(playerId)).toEqual({
        current_length: 3,
        current_end_date: '2026-12-11',
        longest_length: 3,
        longest_end_date: '2026-12-11',
      })
      // One missed day is covered and not counted (ADR-0044).
      now = noon('2026-12-13')
      expect((await today(app, token)).streak).toEqual({ current: 3, longest: 3, rested: true })
      await playDaily(app, token)
      expect(await streakRow(playerId)).toEqual({
        current_length: 4,
        current_end_date: '2026-12-13',
        longest_length: 4,
        longest_end_date: '2026-12-13',
      })
      expect((await today(app, token)).streak).toEqual({ current: 4, longest: 4, rested: true })
      // A second difficulty on the same date doesn't lengthen the run.
      await playDaily(app, token, 'hard')
      expect(await streakRow(playerId)).toMatchObject({ current_length: 4 })

      now = noon('2026-12-14')
      expect((await today(app, token)).streak).toEqual({ current: 4, longest: 4, rested: false })
      // The 14th can't be covered too: it is two days after the 12th.
      now = noon('2026-12-15')
      expect((await today(app, token)).streak).toEqual({ current: 0, longest: 4, rested: false })
    })

    it('out of order: a round started before London midnight that finishes after the next day’s round still counts', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      // December: London is UTC. Bound to 2026-12-09, its deadline is 00:01 on the 10th.
      now = Date.parse('2026-12-09T23:59:00Z')
      const late = await start(app, token, { mode: 'daily', difficulty: 'easy' })
      expect(late.dateKey).toBe(TODAY)
      now = Date.parse('2026-12-10T00:00:10Z')
      const next = await playDaily(app, token)
      expect(next.dateKey).toBe('2026-12-10')
      expect(await streakRow(playerId)).toMatchObject({ current_length: 1 })

      now = Date.parse('2026-12-10T00:00:30Z')
      const res = await act(app, late.roundId, { type: 'FINISH' }, token)
      expect(RoundView.parse(res.json())).toMatchObject({ status: 'finished', endReason: 'ended' })
      expect(await streakRow(playerId)).toEqual({
        current_length: 2,
        current_end_date: '2026-12-10',
        longest_length: 2,
        longest_end_date: '2026-12-10',
      })
      // Today's view is about the 10th only.
      const t = await today(app, token)
      expect(t.difficulties.easy).toMatchObject({ roundId: next.roundId, status: 'finished' })
    })

    it('DST: dates either side of the clocks going forward are consecutive; 23:30 UTC on the 28th is the 29th', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      now = noon('2027-03-27')
      await playDaily(app, token)
      now = noon('2027-03-28')
      await playDaily(app, token)
      now = Date.parse('2027-03-28T23:30:00Z') // 00:30 BST on 2027-03-29
      const v = await playDaily(app, token)
      expect(v.dateKey).toBe('2027-03-29')
      expect(await streakRow(playerId)).toEqual({
        current_length: 3,
        current_end_date: '2027-03-29',
        longest_length: 3,
        longest_end_date: '2027-03-29',
      })
      const t = await today(app, token)
      expect(t).toMatchObject({
        dateKey: '2027-03-29',
        // Next London midnight in BST is 23:00 UTC.
        nextResetAt: '2027-03-29T23:00:00.000Z',
        streak: { current: 3, longest: 3, rested: false },
      })
    })

    it('every round that leaves playing enqueues one round_finished job; the job runs without player data', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const d = await playDaily(app, token, 'easy', 7)
      const u = await start(app, token, {
        mode: 'unlimited',
        difficulty: 'easy',
        categories: [MAIN],
        relaxed: true,
      })
      await act(app, u.roundId, { type: 'FINISH' }, token)
      await start(app, token, { mode: 'daily', difficulty: 'medium' }) // still playing: no job
      const { rows } = await owner.query('select kind, payload, dedupe_key from job order by id')
      expect(rows).toEqual([
        {
          kind: 'round_finished',
          payload: { roundId: d.roundId },
          dedupe_key: `round_finished:${d.roundId}`,
        },
        {
          kind: 'round_finished',
          payload: { roundId: u.roundId },
          dedupe_key: `round_finished:${u.roundId}`,
        },
      ])
      expect(JSON.stringify(rows)).not.toContain(playerId)
      expect(await app.jobs.runDue()).toEqual({ claimed: 2, succeeded: 2, retried: 0, failed: 0 })
      expect(await count('job')).toBe(0)
    })

    it('periodic maintenance runs as t10_app: retention and round_action partition upkeep', async () => {
      const app = await make()
      const due = await app.jobs.schedulePeriodic()
      expect(due).toBeGreaterThanOrEqual(7)
      expect(await app.jobs.runDue()).toEqual({
        claimed: due,
        succeeded: due,
        retried: 0,
        failed: 0,
      })
      expect(await app.jobs.schedulePeriodic()).toBe(0)
      const { rows } = await owner.query<{ n: number }>(
        `select count(*)::int as n from pg_inherits where inhparent = 'round_action'::regclass
       and inhrelid::regclass::text >= 'round_action_p20261207'`,
      )
      // From the week of T0, nine weeks exist.
      expect(rows[0]?.n).toBeGreaterThanOrEqual(9)
    })

    it('GET /api/v1/categories: active categories in display order with verified counts per difficulty', async () => {
      const app = await make()
      const res = await app.inject({ method: 'GET', url: '/api/v1/categories' })
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('public, max-age=60')
      const { categories } = CategoriesResponse.parse(res.json())
      const { rows } = await owner.query<{ id: string }>(
        'select id from category where active order by sort_order, id',
      )
      expect(categories.map((c) => c.id)).toEqual(rows.map((r) => r.id))
      expect(categories.find((c) => c.id === MAIN)?.questions).toEqual({
        easy: 6,
        medium: 6,
        hard: 6,
        total: 18,
      })
      expect(categories.find((c) => c.id === OTHER)?.questions).toEqual({
        easy: 6,
        medium: 0,
        hard: 0,
        total: 6,
      })
      expect(await count('player')).toBe(0)
    })
  },
)

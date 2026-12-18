import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { CategoriesResponse, DailyToday, MeResponse, RoundView } from '@t10/contracts'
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
const EASY_MS = 120_000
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
      await owner.query('truncate job, job_schedule')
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

    async function make(): Promise<FastifyInstance> {
      const app = await buildApp({
        config: loadConfig({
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
        streak: { current: 1, longest: 1 },
      })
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
      expect(t.streak).toEqual({ current: 0, longest: 0 })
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
      now = T0 + EASY_MS + GRACE + 1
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
      now = T0 + EASY_MS + GRACE + 1
      expect(await app.rounds.sweep()).toBe(1)
      expect(await count('daily_progress')).toBe(0)
      expect(await count('player_streak')).toBe(0)
    })

    it('streak: consecutive dates, a one-day gap, and the display rule (alive until the end of the next day)', async () => {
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
      now = noon('2026-12-13')
      await playDaily(app, token)
      expect(await streakRow(playerId)).toEqual({
        current_length: 1,
        current_end_date: '2026-12-13',
        longest_length: 3,
        longest_end_date: '2026-12-11',
      })
      // A second difficulty on the same date doesn't lengthen the run.
      await playDaily(app, token, 'hard')
      expect(await streakRow(playerId)).toMatchObject({ current_length: 1 })

      now = noon('2026-12-14')
      expect((await today(app, token)).streak).toEqual({ current: 1, longest: 3 })
      now = noon('2026-12-15')
      expect((await today(app, token)).streak).toEqual({ current: 0, longest: 3 })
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
        streak: { current: 3, longest: 3 },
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
      expect(await app.jobs.schedulePeriodic()).toBe(4)
      expect(await app.jobs.runDue()).toEqual({ claimed: 4, succeeded: 4, retried: 0, failed: 0 })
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

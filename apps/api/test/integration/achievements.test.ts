import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { Achievements, Features, MeResponse, RoundView } from '@t10/contracts'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { awardAchievements, awardPastPlay } from '../../src/modules/achievements'
import { MAIN, seedRoundContent, template } from './fixtures'

const templateUrl = inject('databaseUrl')

const TODAY = '2026-12-09'
const T0 = Date.parse(`${TODAY}T10:00:00Z`)
const WEEK = 7 * 86_400_000
const GRACE = 2000
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const DATES = ['2026-12-10', '2026-12-11']

const rank = (n: number) => template.answers.find((a) => a.rank === n)?.canonical ?? ''
/** Noon UTC is the same London date in winter and summer. */
const noon = (date: string) => Date.parse(`${date}T12:00:00Z`)

describe.skipIf(templateUrl === null)(
  'achievements: awarding and reading (ADR-0045, Postgres, as t10_app)',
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
      dbName = `achievements_${suffix}`
      role = `t10_app_ac_${suffix.slice(0, 12)}`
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

    async function make(extra: Record<string, string> = {}): Promise<FastifyInstance> {
      const app = await buildApp({
        config: loadConfig({
          NODE_ENV: 'test',
          DATABASE_URL: appUrl,
          SESSION_TOKEN_PEPPER: PEPPER,
          SUBMIT_GRACE_MS: String(GRACE),
          ROUND_SWEEP_INTERVAL_MS: '0',
          JOB_POLL_INTERVAL_MS: '0',
          ACHIEVEMENTS_ENABLED: 'true',
          ...extra,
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

    const view = (app: FastifyInstance, token?: string) =>
      app.inject({ method: 'GET', url: '/api/v1/me/achievements', ...cookies(token) })
    const seen = (app: FastifyInstance, ids: string[], token?: string) =>
      post(app, '/api/v1/me/achievements/seen', { ids }, token)
    async function achievements(app: FastifyInstance, token?: string): Promise<Achievements> {
      const res = await view(app, token)
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      return Achievements.parse(res.json())
    }
    const runJobs = async (app: FastifyInstance) => {
      while ((await app.jobs.runDue()).claimed > 0);
    }
    const stored = async (playerId: string) =>
      (
        await owner.query<{ id: string; earned_at: Date; seen_at: Date | null }>(
          `select achievement_id as id, earned_at, seen_at from player_achievement
           where player_id = $1 order by achievement_id`,
          [playerId],
        )
      ).rows

    it('is off without ACHIEVEMENTS_ENABLED: 404, features say so, and a round awards nothing', async () => {
      const app = await make({ ACHIEVEMENTS_ENABLED: 'false' })
      const { playerId, token } = await guest(app)
      await playDaily(app, token, 'easy', 10)
      await runJobs(app)
      expect(await stored(playerId)).toEqual([])
      for (const res of [await view(app, token), await seen(app, ['ten-pointer'], token)]) {
        expect(res.statusCode).toBe(404)
        expect(res.json()).toMatchObject({ type: 'achievements_off' })
      }
      const features = async (a: FastifyInstance) =>
        Features.parse((await a.inject('/api/v1/features')).json()).achievements
      expect(await features(app)).toBe(false)
      expect(await features(await make())).toBe(true)
    })

    it('the job after a round awards what it earned, once, at the time it finished', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const finished = new Date(now).toISOString()
      await playDaily(app, token, 'easy', 10)
      expect(await stored(playerId)).toEqual([])
      now += 60_000
      await runJobs(app)
      const rows = await stored(playerId)
      expect(rows.map((r) => r.id)).toEqual(['off-the-mark', 'ten-pointer'])
      for (const r of rows) expect(r.earned_at.toISOString()).toBe(finished)

      await playDaily(app, token, 'medium', 10)
      await runJobs(app)
      expect(await stored(playerId)).toEqual(rows)
    })

    it('opening results awards at once, without waiting for the job', async () => {
      const app = await make()
      const { token } = await guest(app)
      const finished = new Date(now).toISOString()
      await playDaily(app, token, 'easy', 1)
      const got = await achievements(app, token)
      expect(got.earned).toEqual([
        { id: 'off-the-mark', earnedAt: finished, seen: false },
        { id: 'top-of-the-list', earnedAt: finished, seen: false },
      ])
      expect(got.progress).toContainEqual({ id: 'high-five', current: 1, target: 5 })
      expect(got.progress).toContainEqual({ id: 'all-rounder', current: 1, target: 13 })
    })

    it('past play: the weekly check awards everyone their earlier rounds, whether or not they come back', async () => {
      const off = await make({ ACHIEVEMENTS_ENABLED: 'false' })
      const one = await guest(off)
      const two = await guest(off)
      const none = await guest(off)
      const finished = new Date(now)
      await playDaily(off, one.token, 'easy', 10)
      await playDaily(off, two.token, 'easy', 1)
      await runJobs(off)
      now += 7 * 86_400_000

      // Off: never scheduled.
      await off.jobs.schedulePeriodic()
      await runJobs(off)
      expect(await stored(one.playerId)).toEqual([])

      const on = await make({ JOB_BATCH_SIZE: '50' })
      await on.jobs.schedulePeriodic()
      await runJobs(on)
      const rows = await stored(one.playerId)
      expect(rows).toEqual([
        { id: 'off-the-mark', earned_at: finished, seen_at: null },
        { id: 'ten-pointer', earned_at: finished, seen_at: null },
      ])
      expect((await stored(two.playerId)).map((r) => r.id)).toEqual([
        'off-the-mark',
        'top-of-the-list',
      ])
      expect(await stored(none.playerId)).toEqual([])

      // Again a week later: nothing changes.
      now += 7 * 86_400_000
      await on.jobs.schedulePeriodic()
      await runJobs(on)
      expect(await stored(one.playerId)).toEqual(rows)
    })

    it('past play: goes through every player, one page at a time', async () => {
      const off = await make({ ACHIEVEMENTS_ENABLED: 'false' })
      const players: string[] = []
      for (let i = 0; i < 5; i++) {
        const { playerId, token } = await guest(off)
        await playDaily(off, token, 'easy', 10)
        players.push(playerId)
      }
      expect(await awardPastPlay(ownerDb.db, 2)).toEqual({ players: 5, awarded: 10 })
      for (const id of players) expect(await stored(id)).toHaveLength(2)
      expect(await awardPastPlay(ownerDb.db, 2)).toEqual({ players: 5, awarded: 0 })
    })

    it('medals (ADR-0047): counts, and a tier stored once the way an achievement is', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const { roundId } = await playDaily(app, token, 'easy', 10)
      // The same round 25 times in all, a month apart so that its question counts each time.
      await owner.query(
        `with r as (
           insert into round select (jsonb_populate_record(r, jsonb_build_object(
             'id', gen_random_uuid(), 'mode', 'unlimited', 'daily_date', null, 'categories', jsonb_build_array($2::text),
             'start_idempotency_key', null,
             'finished_at', r.finished_at + make_interval(days => 31 * n)))).*
           from round r, generate_series(1, 24) n where r.id = $1 returning id),
         q as (insert into round_question select (jsonb_populate_record(q, jsonb_build_object('round_id', r.id))).*
           from round_question q, r where q.round_id = $1)
         insert into round_answer select (jsonb_populate_record(a, jsonb_build_object('round_id', r.id))).*
         from round_answer a, r where a.round_id = $1`,
        [roundId, MAIN],
      )
      const got = await achievements(app, token)
      expect(got.medals).toContainEqual({ id: 'top-10-answers', count: 25 })
      expect(got.medals).toContainEqual({ id: MAIN, count: 25 })
      expect(got.medals).toContainEqual({ id: 'dailies', count: 1 })
      const id = `medal-${MAIN}-bronze`
      expect(got.earned).toContainEqual(expect.objectContaining({ id, seen: false }))
      expect((await stored(playerId)).map((r) => r.id)).toContain(id)
      expect((await seen(app, [id], token)).statusCode).toBe(204)
      expect((await achievements(app, token)).earned).toContainEqual(
        expect.objectContaining({ id, seen: true }),
      )
      expect((await achievements(app)).medals).toContainEqual({ id: MAIN, count: 0 })
    })

    it('two checks at the same moment award each achievement once', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      await playDaily(app, token, 'easy', 10)
      await Promise.all([view(app, token), view(app, token), runJobs(app)])
      expect((await stored(playerId)).map((r) => r.id)).toEqual(['off-the-mark', 'ten-pointer'])
    })

    it('marks as seen the ones shown, once, and ignores ids it does not know', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      await playDaily(app, token, 'easy', 10)
      await achievements(app, token)
      expect((await seen(app, ['ten-pointer', 'not-one'], token)).statusCode).toBe(204)
      expect((await achievements(app, token)).earned.map((e) => [e.id, e.seen])).toEqual([
        ['off-the-mark', false],
        ['ten-pointer', true],
      ])
      const first = await stored(playerId)
      now += 60_000
      expect((await seen(app, ['ten-pointer'], token)).statusCode).toBe(204)
      expect(await stored(playerId)).toEqual(first)
    })

    it("never touches another player's, and never creates a player", async () => {
      const app = await make()
      const a = await guest(app)
      const b = await guest(app)
      await playDaily(app, a.token, 'easy', 10)
      await achievements(app, a.token)
      await seen(app, ['ten-pointer'], b.token)
      expect((await stored(a.playerId)).every((r) => r.seen_at === null)).toBe(true)
      expect((await achievements(app, b.token)).earned).toEqual([])

      const nobody = await achievements(app)
      expect(nobody.earned).toEqual([])
      expect(nobody.progress).toContainEqual({ id: 'high-five', current: 0, target: 5 })
      expect((await seen(app, ['ten-pointer'])).statusCode).toBe(204)
      expect((await owner.query('select 1 from player')).rowCount).toBe(2)
    })

    it('Relaxed, imported and abandoned rounds earn nothing', async () => {
      const app = await make()
      const { token } = await guest(app)
      const relaxed = await start(app, token, {
        mode: 'unlimited',
        difficulty: 'easy',
        categories: [MAIN],
        relaxed: true,
      })
      await act(app, relaxed.roundId, { type: 'FINISH' }, token)
      const { roundId: imported } = await playDaily(app, token, 'easy', 10)
      await owner.query(
        `update round set source = 'import', source_round_ref = 'x' where id = $1`,
        [imported],
      )
      const { roundId: abandoned } = await playDaily(app, token, 'medium', 10)
      await owner.query(`update round set status = 'abandoned' where id = $1`, [abandoned])
      expect((await achievements(app, token)).earned).toEqual([])
    })

    it('a streak is worked out from Daily dates; three levels in a day is a Daily Triple', async () => {
      const app = await make()
      const { token } = await guest(app)
      for (const d of ['easy', 'medium', 'hard']) await playDaily(app, token, d)
      for (const date of DATES) {
        now = noon(date)
        await playDaily(app, token)
      }
      expect((await achievements(app, token)).earned.map((e) => e.id).sort()).toEqual([
        'daily-triple',
        'off-the-mark',
        'warming-up',
      ])
    })

    it('turned off with a round still waiting: the job awards nothing', async () => {
      const { playerId, token } = await guest(await make())
      await playDaily(await make(), token, 'easy', 10)
      await runJobs(await make({ ACHIEVEMENTS_ENABLED: 'false' }))
      expect(await stored(playerId)).toEqual([])
    })

    it.each([[['bad\u0000id']], [['UPPER']], [[]], [['a'.repeat(41)]]])(
      'refuses ids that cannot be one: %j',
      async (ids) => {
        const app = await make()
        const { token } = await guest(app)
        expect((await seen(app, ids, token)).statusCode).toBe(400)
      },
    )

    it('a player deleted in the middle of a check is not an error', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      await playDaily(app, token, 'easy', 10)
      await owner.query('begin')
      await owner.query('delete from player where id = $1', [playerId])
      // Reads the rounds, then waits on the delete to store what they earned.
      const reading = view(app, token)
      await new Promise((r) => setTimeout(r, 300))
      await owner.query('commit')
      expect((await reading).statusCode).toBe(200)
      expect(await stored(playerId)).toEqual([])
    })

    it('a round that ran out of time counts once it is swept', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId } = await start(app, token, { mode: 'daily', difficulty: 'easy' })
      await act(app, roundId, { type: 'SUBMIT', position: 0, text: rank(10) }, token)
      expect((await achievements(app, token)).earned).toEqual([])
      now += 10 * 60_000
      await app.rounds.sweep()
      expect((await achievements(app, token)).earned.map((e) => e.id)).toEqual([
        'off-the-mark',
        'ten-pointer',
      ])
    })

    it('what a guest earned stays with them: it is in their data export', async () => {
      const app = await make()
      const { token } = await guest(app)
      await playDaily(app, token, 'easy', 10)
      await achievements(app, token)
      const res = await app.inject({ method: 'GET', url: '/api/v1/me/export', ...cookies(token) })
      expect(res.statusCode).toBe(200)
      expect(res.body).toContain('player_achievement')
      expect(res.body).toContain('ten-pointer')
    })

    it('a player deleted before the job runs is not an error', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      await playDaily(app, token)
      await owner.query('delete from player where id = $1', [playerId])
      expect(await app.jobs.runDue()).toMatchObject({ retried: 0, failed: 0 })
      if (app.database) expect(await awardAchievements(app.database.db, playerId)).toEqual([])
    })
  },
)

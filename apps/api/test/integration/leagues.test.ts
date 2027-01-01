import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import {
  Achievements,
  LeagueView,
  MeResponse,
  PlayerExport,
  PrivateLeague,
  PrivateLeagueInvite,
  PrivateLeagueList,
  RoundView,
} from '@t10/contracts'
import { PRIVATE_LEAGUES_PER_PLAYER, PRIVATE_LEAGUE_SIZE } from '@t10/domain'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { silentReporter } from '../../src/platform/reporter'
import { decideReview, heldWeeks } from '../../src/modules/leagues'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { SIGN_IN_COOKIE } from '../../src/modules/identity/signInRoutes'
import { seedRoundContent, template } from './fixtures'

const templateUrl = inject('databaseUrl')

/** A season is a week, Monday to Sunday (ADR-0046). Play starts on a Friday. */
const SEASON = '2027-01-04'
const FIRST_DAY = '2027-01-08'
const NEXT_SEASON = '2027-01-11'
/** The change from months to weeks: a Sunday in December's season, and the first weekly Monday. */
const CHANGEOVER = ['2026-12-27', '2026-12-28']
const DAY = 86_400_000
const T0 = Date.parse(`${FIRST_DAY}T10:00:00Z`)
const DATES = Array.from({ length: 9 }, (_, i) =>
  new Date(T0 + (i + 1) * DAY).toISOString().slice(0, 10),
)
const ORIGIN = 'https://trivia.example'
const CLIENT_ID = 'client-id.apps.googleusercontent.com'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const rank = (n: number) => template.answers.find((a) => a.rank === n)?.canonical ?? ''

describe.skipIf(templateUrl === null)('sign-in and leagues (Postgres, as t10_app)', () => {
  let dbName: string
  let role: string
  let owner: pg.Client
  let ownerDb: Database
  let appUrl: string
  let now = T0
  /** The claims Google's token endpoint answers with next, over the good ones. */
  let claims: Record<string, unknown> = {}
  let tokenRequests: URLSearchParams[] = []
  let expectedNonce = ''
  let alerts: [string, Record<string, number> | undefined][] = []
  const apps: FastifyInstance[] = []

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u
  }

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `leagues_${suffix}`
    role = `t10_app_lg_${suffix.slice(0, 12)}`
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(
      `create database ${dbName} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
    )
    await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
    await admin.end()
    const url = withDb(dbName)
    owner = new pg.Client({ connectionString: url.toString() })
    await owner.connect()
    await owner.query('select t10_create_round_action_partitions($1, 4)', [new Date(T0 - 14 * DAY)])
    ownerDb = createDatabase({ url: url.toString(), poolMax: 2 })
    await seedRoundContent(ownerDb.db, FIRST_DAY, [...CHANGEOVER, ...DATES])
    url.username = role
    url.password = 'it-only'
    appUrl = url.toString()
  })

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()))
    await owner.query(
      'truncate player, league_week, league_group, private_league, job, job_schedule, daily_score_bucket cascade',
    )
    now = T0
    claims = {}
    tokenRequests = []
    alerts = []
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

  const google = (async (_url, init) => {
    tokenRequests.push(new URLSearchParams(String(init?.body)))
    const payload = {
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      sub: 'google-1',
      exp: Math.floor(now / 1000) + 3600,
      nonce: expectedNonce,
      ...claims,
    }
    const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    return new Response(
      JSON.stringify({ id_token: `${part({ alg: 'RS256' })}.${part(payload)}.sig` }),
      { status: 200 },
    )
  }) as typeof fetch

  async function make(env: Record<string, string> = {}): Promise<FastifyInstance> {
    const app = await buildApp({
      config: loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: appUrl,
        PUBLIC_ORIGIN: ORIGIN,
        GOOGLE_CLIENT_ID: CLIENT_ID,
        GOOGLE_CLIENT_SECRET: 'client-secret',
        LEAGUES_ENABLED: 'true',
        LEAGUE_TIERS_OPEN: 'true',
        ROUND_SWEEP_INTERVAL_MS: '0',
        JOB_POLL_INTERVAL_MS: '0',
        RATE_LIMIT_GUEST_CREATE_PER_HOUR: '1000',
        RATE_LIMIT_SIGN_IN_PER_HOUR: '1000',
        ...env,
      }),
      clock: { now: () => now },
      logger: false,
      signInFetch: google,
      reporter: {
        ...silentReporter,
        alert: (key, _message, data) => void alerts.push([key, data]),
      },
    })
    // Signs in without the round trip, so that two can race.
    app.get('/api/v1/__signin', async (request, reply) => ({
      result: await app.identity.signIn(request, reply, {
        provider: 'google',
        subject: 'google-1',
      }),
    }))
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
  const cookieOf = (res: { headers: Record<string, unknown> }, name: string) =>
    [res.headers['set-cookie'] ?? []]
      .flat()
      .map(String)
      .find((c) => c.startsWith(`${name}=`))
      ?.split(';')[0]
      ?.slice(name.length + 1)

  async function guest(app: FastifyInstance) {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: JSON_SAME_ORIGIN,
      payload: JSON.stringify({ avatarId: 'default' }),
    })
    return {
      token: cookieOf(res, SESSION_COOKIE) ?? '',
      playerId: MeResponse.parse(res.json()).playerId,
    }
  }

  /** The whole browser round trip. Returns where it ended and the session it left. */
  async function signIn(app: FastifyInstance, subject: string, token?: string, query = '') {
    claims = { sub: subject, ...claims }
    const started = await post(app, '/api/v1/auth/google/start', { returnTo: 'league' }, token)
    expect(started.statusCode).toBe(200)
    const url = new URL(started.json<{ url: string }>().url)
    expectedNonce = url.searchParams.get('nonce') ?? ''
    const attempt = cookieOf(started, SIGN_IN_COOKIE) ?? ''
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/google/callback?${query || `code=abc&state=${url.searchParams.get('state')}`}`,
      cookies: { [SIGN_IN_COOKIE]: attempt, ...(token ? { [SESSION_COOKIE]: token } : {}) },
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    claims = {}
    expect(res.statusCode).toBe(303)
    expect(cookieOf(res, SIGN_IN_COOKIE)).toBe('')
    return { location: res.headers.location, token: cookieOf(res, SESSION_COOKIE), url }
  }

  const get = (app: FastifyInstance, url: string, token?: string) =>
    app.inject({ method: 'GET', url, ...cookies(token) })
  const me = async (app: FastifyInstance, token?: string) =>
    MeResponse.parse((await get(app, '/api/v1/me', token)).json())

  async function league(app: FastifyInstance, token?: string): Promise<LeagueView> {
    const res = await get(app, '/api/v1/league', token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    return LeagueView.parse(res.json())
  }
  async function join(app: FastifyInstance, token: string): Promise<LeagueView> {
    const res = await post(app, '/api/v1/league/join', undefined, token)
    expect(res.statusCode).toBe(200)
    return LeagueView.parse(res.json())
  }

  async function playDaily(app: FastifyInstance, token: string, points: number, d = 'easy') {
    const started = await post(app, '/api/v1/rounds', { mode: 'daily', difficulty: d }, token)
    expect(started.statusCode).toBe(201)
    const { roundId } = RoundView.parse(started.json())
    const act = (body: unknown) => post(app, `/api/v1/rounds/${roundId}/actions`, body, token)
    if (points > 0) await act({ type: 'SUBMIT', position: 0, text: rank(points) })
    expect((await act({ type: 'FINISH' })).statusCode).toBe(200)
  }

  /** A registered player in leagues. */
  async function leaguePlayer(app: FastifyInstance, name: string) {
    const { token } = await signIn(app, name)
    const session = token ?? ''
    await join(app, session)
    return { token: session, playerId: (await me(app, session)).playerId }
  }

  async function runJobs(app: FastifyInstance) {
    await app.jobs.schedulePeriodic()
    for (;;) {
      const r = await app.jobs.runDue()
      expect([r.retried, r.failed]).toEqual([0, 0])
      if (r.claimed === 0) return
    }
  }

  const one = async <T extends object>(sql: string, params: unknown[] = []) =>
    (await owner.query<T>(sql, params)).rows[0]
  const table = (v: LeagueView) => (v.status === 'active' ? v.standings : [])

  describe('Google sign-in (ADR-0019 §2)', () => {
    it('sends the browser to Google with state, nonce and PKCE, and proves the verifier afterwards', async () => {
      const app = await make()
      const { url, location } = await signIn(app, 'google-1')
      expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        client_id: CLIENT_ID,
        redirect_uri: `${ORIGIN}/api/v1/auth/google/callback`,
        response_type: 'code',
        scope: 'openid email',
        code_challenge_method: 'S256',
      })
      expect(location).toBe('/league?signin=linked')
      expect(tokenRequests).toHaveLength(1)
      const sent = tokenRequests[0]
      expect(sent?.get('code_verifier')).toMatch(/^[\w-]{43}$/)
      expect(url.toString()).not.toContain(sent?.get('code_verifier'))
    })

    it('registers the current guest: same player, rounds and streak kept, new session, old one dead', async () => {
      const app = await make()
      const g = await guest(app)
      await playDaily(app, g.token, 5)
      const { token } = await signIn(app, 'google-1', g.token)
      expect(token).not.toBe(g.token)
      expect(await me(app, token)).toMatchObject({ playerId: g.playerId, kind: 'registered' })
      expect((await get(app, '/api/v1/me', g.token)).statusCode).toBe(204)
      const today = (await get(app, '/api/v1/daily/today', token)).json()
      expect(today).toMatchObject({ streak: { current: 1 }, difficulties: { easy: { score: 5 } } })
    })

    it('a second device signs in to the same player; its guest is left alone', async () => {
      const app = await make()
      const first = await signIn(app, 'google-1')
      const player = (await me(app, first.token)).playerId
      const other = await guest(app)
      const second = await signIn(app, 'google-1', other.token)
      expect(second.location).toBe('/league?signin=existing')
      expect((await me(app, second.token)).playerId).toBe(player)
      expect((await me(app, first.token)).playerId).toBe(player)
      expect(await one('select kind from player where id = $1', [other.playerId])).toEqual({
        kind: 'guest',
      })
    })

    it('another person on a signed-in browser gets their own player', async () => {
      const app = await make()
      const a = await signIn(app, 'google-1')
      const first = (await me(app, a.token)).playerId
      const b = await signIn(app, 'google-2', a.token)
      expect(b.location).toBe('/league?signin=linked')
      expect((await me(app, b.token)).playerId).not.toBe(first)
      expect(await one('select count(*)::int as n from account')).toEqual({ n: 2 })
    })

    it('two first sign-ins with one login at once make one account', async () => {
      const app = await make()
      const [a, b] = await Promise.all([guest(app), guest(app)])
      const results = await Promise.all(
        [a, b].map(async (g) => (await get(app, '/api/v1/__signin', g.token)).json().result),
      )
      expect(results.sort()).toEqual(['existing', 'linked'])
      expect(await one('select count(*)::int as n from account')).toEqual({ n: 1 })
      expect(await one(`select count(*)::int as n from player where kind = 'registered'`)).toEqual({
        n: 1,
      })
    })

    it.each([
      ['another client', { aud: 'someone-else' }],
      ['another issuer', { iss: 'https://evil.example' }],
      ['an old token', { exp: Math.floor(T0 / 1000) - 3600 }],
      ['another attempt', { nonce: 'other' }],
    ])('refuses a token for %s', async (_name, bad) => {
      const app = await make()
      claims = bad
      const r = await signIn(app, 'google-1')
      expect(r).toMatchObject({ location: '/league?signin=failed', token: undefined })
      expect(await one('select count(*)::int as n from player')).toEqual({ n: 0 })
    })

    it('refuses a wrong state without calling Google, and reports a cancelled sign-in', async () => {
      const app = await make()
      expect((await signIn(app, 'x', undefined, 'code=abc&state=forged')).location).toBe(
        '/league?signin=failed',
      )
      const noCookie = await get(app, '/api/v1/auth/google/callback?code=abc&state=s')
      // No attempt, so no page to go back to: the home page, not a leagues page that may be off.
      expect(noCookie.headers.location).toBe('/?signin=failed')
      const started = await post(app, '/api/v1/auth/google/start', { returnTo: 'stats' })
      const state = new URL(started.json<{ url: string }>().url).searchParams.get('state')
      const cancelled = await app.inject({
        method: 'GET',
        url: `/api/v1/auth/google/callback?error=access_denied&state=${state}`,
        cookies: { [SIGN_IN_COOKIE]: cookieOf(started, SIGN_IN_COOKIE) ?? '' },
      })
      expect(cancelled.headers.location).toBe('/stats?signin=cancelled')
      for (const [returnTo, path] of [
        ['home', '/'],
        ['daily', '/daily'],
      ]) {
        const again = await post(app, '/api/v1/auth/google/start', { returnTo })
        const againState = new URL(again.json<{ url: string }>().url).searchParams.get('state')
        const back = await app.inject({
          method: 'GET',
          url: `/api/v1/auth/google/callback?error=access_denied&state=${againState}`,
          cookies: { [SIGN_IN_COOKIE]: cookieOf(again, SIGN_IN_COOKIE) ?? '' },
        })
        expect(back.headers.location).toBe(`${path}?signin=cancelled`)
      }
      expect(tokenRequests).toHaveLength(0)
    })

    it('a rate-limited callback says busy, not failed, and returns to the page it started from', async () => {
      const app = await make({ RATE_LIMIT_SIGN_IN_PER_HOUR: '1' })
      expect((await signIn(app, 'google-1')).location).toBe('/league?signin=linked')
      const second = await signIn(app, 'google-2')
      expect(second).toMatchObject({ location: '/league?signin=busy', token: undefined })
      expect(await one('select count(*)::int as n from player')).toEqual({ n: 1 })
    })

    it('is off without credentials', async () => {
      const app = await make({
        GOOGLE_CLIENT_ID: undefined as never,
        GOOGLE_CLIENT_SECRET: undefined as never,
        LEAGUES_ENABLED: 'false',
      })
      expect((await get(app, '/api/v1/features')).json()).toEqual({
        leagues: false,
        leagueTiers: true,
        signIn: [],
        reminderKey: null,
        botCheckKey: null,
        achievements: false,
      })
      const res = await post(app, '/api/v1/auth/google/start', { returnTo: 'league' })
      expect(res.statusCode).toBe(404)
      expect(await league(app)).toEqual({ status: 'off' })
      expect((await post(app, '/api/v1/league/join', undefined)).statusCode).toBe(404)
    })
  })

  describe('leagues (ADR-0019)', () => {
    it('guests are asked to sign in, and a read never creates a player', async () => {
      const app = await make()
      expect(await league(app)).toEqual({ status: 'sign-in' })
      expect(await one('select count(*)::int as n from player')).toEqual({ n: 0 })
      const g = await guest(app)
      expect(await league(app, g.token)).toEqual({ status: 'sign-in' })
      expect((await post(app, '/api/v1/league/join', undefined, g.token)).statusCode).toBe(403)
    })

    it('a place comes with joining; points are Daily scores only', async () => {
      const app = await make()
      const { token = '' } = await signIn(app, 'a')
      const { username } = (await me(app, token)).profile
      expect(await league(app, token)).toEqual({ status: 'not-joined', username })
      const week = {
        firstDate: SEASON,
        lastDate: '2027-01-10',
        endsAt: '2027-01-11T00:00:00.000Z',
      }
      expect(await join(app, token)).toMatchObject({
        status: 'active',
        tier: 'bronze',
        week,
        standings: [{ rank: 1, username, points: 0, daysPlayed: 0, you: true }],
        lastWeek: null,
        firstWeek: true,
      })
      await playDaily(app, token, 7)
      expect(table(await league(app, token))).toMatchObject([{ points: 7, daysPlayed: 1 }])
      await runJobs(app)
      await playDaily(app, token, 4, 'hard')
      const unlimited = await post(
        app,
        '/api/v1/rounds',
        {
          mode: 'unlimited',
          difficulty: 'easy',
          categories: [template.categoryId],
          relaxed: false,
        },
        token,
      )
      const id = RoundView.parse(unlimited.json()).roundId
      await post(app, `/api/v1/rounds/${id}/actions`, { type: 'FINISH' }, token)
      await runJobs(app)
      const everyView = (value: number, daysPlayed: number) => {
        const rows = [{ rank: 1, username, avatarId: 'default', value, daysPlayed, you: true }]
        return { today: rows, allTime: rows, average: rows }
      }
      expect(await league(app, token)).toEqual({
        status: 'active',
        tier: 'bronze',
        week,
        reportableNames: [],
        standings: [
          {
            rank: 1,
            username,
            avatarId: 'default',
            points: 11,
            daysPlayed: 1,
            you: true,
            outcome: 'stayed',
          },
        ],
        boards: {
          easy: [{ rank: 1, username, avatarId: 'default', points: 7, daysPlayed: 1, you: true }],
          medium: [{ rank: 1, username, avatarId: 'default', points: 0, daysPlayed: 0, you: true }],
          hard: [{ rank: 1, username, avatarId: 'default', points: 4, daysPlayed: 1, you: true }],
        },
        records: {
          today: [{ rank: 1, username, avatarId: 'default', value: 11, daysPlayed: 1, you: true }],
          allTime: [
            { rank: 1, username, avatarId: 'default', value: 11, daysPlayed: 1, you: true },
          ],
          average: [
            { rank: 1, username, avatarId: 'default', value: 11, daysPlayed: 1, you: true },
          ],
        },
        levelRecords: {
          easy: everyView(7, 1),
          medium: everyView(0, 0),
          hard: everyView(4, 1),
        },
        lastWeek: null,
        firstWeek: true,
      })
    })

    it('each difficulty ranks the same players by its own points, and moves nobody (ADR-0019 §7)', async () => {
      const app = await make()
      const [a, b, c] = [
        await leaguePlayer(app, 'a'),
        await leaguePlayer(app, 'b'),
        await leaguePlayer(app, 'c'),
      ]
      const name = async (p: { token: string }) => (await me(app, p.token)).profile.username
      const [an, bn, cn] = [await name(a), await name(b), await name(c)]
      // a: Easy 10, Medium 1 (11). b: Easy 3, Hard 10 (13). c: Medium 5.
      await playDaily(app, a.token, 10, 'easy')
      await playDaily(app, a.token, 1, 'medium')
      await playDaily(app, b.token, 3, 'easy')
      await playDaily(app, b.token, 10, 'hard')
      await playDaily(app, c.token, 5, 'medium')
      await runJobs(app)

      const view = await league(app, a.token)
      if (view.status !== 'active' || !view.boards) throw new Error('expected an active league')
      const names = (rows: { username: string }[]) => rows.map((r) => r.username)
      expect(names(view.standings)).toEqual([bn, an, cn])
      expect(names(view.boards.easy)).toEqual([an, bn, cn])
      expect(names(view.boards.medium)).toEqual([cn, an, bn])
      expect(names(view.boards.hard).at(0)).toBe(bn)
      expect(view.boards.easy.map((r) => [r.points, r.daysPlayed])).toEqual([
        [10, 1],
        [3, 1],
        [0, 0],
      ])
      expect(view.boards.medium.map((r) => [r.points, r.daysPlayed])).toEqual([
        [5, 1],
        [1, 1],
        [0, 0],
      ])
      // Only the viewer is marked, ranks are 1..3 on every board, and no board carries an outcome.
      for (const rows of Object.values(view.boards)) {
        expect(rows.map((r) => r.rank)).toEqual([1, 2, 3])
        expect(rows.filter((r) => r.you).map((r) => r.username)).toEqual([an])
        for (const row of rows) expect(row).not.toHaveProperty('outcome')
      }
      // Overall is what places everyone: the same ranks as before the boards existed.
      expect(view.standings.map((r) => r.points)).toEqual([13, 11, 5])
    })

    it('Dailies from the day of joining count, earlier ones do not', async () => {
      const app = await make()
      const g = await guest(app)
      await playDaily(app, g.token, 9)
      now += DAY
      await playDaily(app, g.token, 6)
      const { token = '' } = await signIn(app, 'a', g.token)
      const v = await join(app, token)
      expect(table(v)).toMatchObject([{ points: 6, daysPlayed: 1 }])
    })

    it('ranks the same players today, over all time and by average (ADR-0037)', async () => {
      const app = await make()
      // a plays a day before joining: those points don't count.
      const g = await guest(app)
      await playDaily(app, g.token, 9)
      now += DAY
      const { token: aToken = '' } = await signIn(app, 'a', g.token)
      await join(app, aToken)
      const b = await leaguePlayer(app, 'b')
      const names = await Promise.all(
        [aToken, b.token].map(async (t) => (await me(app, t)).profile.username),
      )
      await playDaily(app, aToken, 2)
      await playDaily(app, b.token, 10)
      now += DAY
      await playDaily(app, aToken, 9)
      await runJobs(app)

      const board = async () => {
        const v = await league(app, aToken)
        if (v.status !== 'active' || !v.records) throw new Error('expected an active league')
        return Object.fromEntries(
          Object.entries(v.records).map(([view, rows]) => [
            view,
            rows.map((r) => ['ab'[names.indexOf(r.username)], r.value, r.daysPlayed, r.you]),
          ]),
        )
      }
      expect(await board()).toEqual({
        today: [
          ['a', 9, 1, true],
          ['b', 0, 0, false],
        ],
        allTime: [
          ['a', 11, 2, true],
          ['b', 10, 1, false],
        ],
        average: [
          ['b', 10, 1, false],
          ['a', 5.5, 2, true],
        ],
      })

      // All time goes past the week.
      now = Date.parse(`${NEXT_SEASON}T02:00:00Z`)
      await runJobs(app)
      await playDaily(app, aToken, 4)
      await runJobs(app)
      const { today, allTime } = await board()
      expect([today?.[0], allTime?.[0]]).toEqual([
        ['a', 4, 1, true],
        ['a', 15, 3, true],
      ])
    })

    it('never puts more than 100 in a league, even when they arrive together', async () => {
      const app = await make()
      await owner.query(
        `with p as (
           insert into player (id, kind, created_at, last_seen_at)
           select gen_random_uuid(), 'registered', $1, $1 from generate_series(1, 110) returning id
         ), prof as (
           insert into player_profile (player_id, username, player_code, updated_at)
           select id, 'P' || substr(replace(id::text, '-', ''), 1, 12),
                  upper(translate(substr(replace(id::text, '-', ''), 1, 8), 'ilou', '0000')), $1 from p
         ), lp as (
           insert into league_player (player_id, joined_date, created_at, updated_at)
           select id, $2, $1, $1 from p
         )
         insert into round (id, player_id, mode, daily_date, difficulty, timing, duration_ms, started_at, ends_at,
                            finished_at, last_action_at, status, end_reason, score, leaderboard_eligible)
         select gen_random_uuid(), id, 'daily', $2, 'easy', 'timed', 120000, $1,
                $1::timestamptz + interval '120 seconds', $1, $1, 'finished', 'ended', 5, true from p`,
        [new Date(T0), FIRST_DAY],
      )
      await owner.query(
        `insert into daily_progress (player_id, daily_date, easy_round_id, easy_score, first_finished_at, updated_at)
         select player_id, daily_date, id, score, finished_at, finished_at from round`,
      )
      const { placeAfterRound } = await import('../../src/modules/leagues')
      const { rows } = await owner.query<{ id: string }>('select id from round')
      const { database } = app
      if (!database) throw new Error('no database')
      await Promise.all(rows.map((r) => placeAfterRound(database.db, r.id, now, true)))
      const sizes = await owner.query<{ n: number }>(
        'select count(*)::int as n from league_member group by group_id order by n desc',
      )
      expect(sizes.rows.map((r) => r.n)).toEqual([100, 10])
    })

    describe('only Bronze until every league can be filled (ADR-0049)', () => {
      const BRONZE_ONLY = { LEAGUE_TIERS_OPEN: 'false' }
      const three = async (app: FastifyInstance) => {
        const players = []
        for (const [name, points] of [
          ['a', 9],
          ['b', 5],
          ['c', 1],
        ] as const) {
          const p = await leaguePlayer(app, name)
          await playDaily(app, p.token, points)
          players.push(p)
        }
        await runJobs(app)
        const [a, b, c] = players
        if (!a || !b || !c) throw new Error('three players')
        return { a, b, c }
      }

      it('nobody moves at the end of the week, and first place is still a win', async () => {
        const app = await make(BRONZE_ONLY)
        const features = await get(app, '/api/v1/features')
        expect(features.json()).toMatchObject({ leagues: true, leagueTiers: false })
        const { a } = await three(app)
        expect(table(await league(app, a.token)).map((s) => [s.points, s.outcome])).toEqual([
          [9, 'stayed'],
          [5, 'stayed'],
          [1, 'stayed'],
        ])
        now = Date.parse(`${NEXT_SEASON}T00:10:00Z`)
        await runJobs(app)
        expect(await league(app, a.token)).toMatchObject({
          tier: 'bronze',
          lastWeek: { rank: 1, points: 9, outcome: 'stayed' },
        })
        expect(await one('select count(*)::int as n from league_win')).toEqual({ n: 1 })
      })

      it('brings everyone back from the other leagues, this week’s points and all', async () => {
        const open = await make()
        const { a, b } = await three(open)
        now = Date.parse(`${NEXT_SEASON}T09:00:00Z`)
        await runJobs(open)
        await playDaily(open, a.token, 4)
        await playDaily(open, b.token, 7)
        await runJobs(open)
        expect(await league(open, a.token)).toMatchObject({ status: 'active', tier: 'silver' })

        const app = await make(BRONZE_ONLY)
        now += 3_600_000
        await runJobs(app)
        const together = await league(app, a.token)
        expect(together).toMatchObject({
          status: 'active',
          tier: 'bronze',
          // What they earned then is kept, but no longer said: they are in Bronze again.
          lastWeek: { rank: 1, outcome: 'stayed' },
        })
        expect(table(together).map((s) => [s.points, s.you])).toEqual([
          [7, false],
          [4, true],
          [0, false],
        ])
        expect(
          await one(`select count(*)::int as n from league_player where tier <> 'bronze'`),
        ).toEqual({ n: 0 })
        const before = await owner.query(
          'select * from league_member order by player_id, week_start',
        )
        now += 3_600_000
        await runJobs(app)
        expect(
          (await owner.query('select * from league_member order by player_id, week_start')).rows,
        ).toEqual(before.rows)
      })
    })

    describe('weeks held for review (ADR-0024 §3)', () => {
      /** Six right answers, `gap` ms apart. The clock moves on. */
      async function playRound(app: FastifyInstance, token: string, points: number[], gap: number) {
        const started = await post(
          app,
          '/api/v1/rounds',
          { mode: 'daily', difficulty: 'easy' },
          token,
        )
        const { roundId } = RoundView.parse(started.json())
        const act = (body: unknown) => post(app, `/api/v1/rounds/${roundId}/actions`, body, token)
        for (const [position, p] of points.entries()) {
          now += gap
          expect((await act({ type: 'SUBMIT', position, text: rank(p) })).statusCode).toBe(200)
          // Ends the pause on the answer, during which the round's clock stands still.
          if (position < points.length - 1)
            expect((await act({ type: 'CONTINUE', position: position + 1 })).statusCode).toBe(200)
        }
        await act({ type: 'FINISH' })
      }

      /** `bot` answers at once and wins; `next` comes second and `last` third. */
      async function heldWeek() {
        const app = await make()
        const bot = await leaguePlayer(app, 'bot')
        const next = await leaguePlayer(app, 'next')
        const last = await leaguePlayer(app, 'last')
        await playRound(app, bot.token, [9, 9, 9, 9, 9, 9], 200)
        await playRound(app, next.token, [5, 5, 5, 5, 5, 5], 8_000)
        await playDaily(app, last.token, 1)
        await runJobs(app)
        // Nothing on the board gives it away during the week.
        expect(table(await league(app, bot.token))[0]).toMatchObject({
          you: true,
          outcome: 'promoted',
        })
        now = Date.parse(`${NEXT_SEASON}T01:00:00Z`)
        await runJobs(app)
        return { app, bot, next }
      }
      const tierOf = async (p: { playerId: string }) =>
        (
          await one<{ tier: string }>('select tier from league_player where player_id = $1', [
            p.playerId,
          ])
        )?.tier
      /** As the script does: on the app's own login. */
      async function decide(playerId: string, decision: 'cleared' | 'upheld') {
        const { db, pool } = createDatabase({ url: appUrl, poolMax: 1 })
        try {
          const held = await heldWeeks(db)
          const code = (
            await one<{ player_code: string }>(
              'select player_code from player_profile where player_id = $1',
              [playerId],
            )
          )?.player_code
          const decided = await decideReview(db, code ?? '', SEASON, decision, now, true)
          return {
            held,
            code,
            decided,
            again: await decideReview(db, code ?? '', SEASON, decision, now, true),
          }
        } finally {
          await pool.end()
        }
      }

      it('holds a week of instant answers, tells us once, and moves the next player up', async () => {
        const { app, bot, next } = await heldWeek()
        // The few Dailies seeded here raise an alert of their own.
        const held = () => alerts.filter(([key]) => key === 'league-review')
        expect(held()).toEqual([['league-review', { held: 1 }]])
        expect(await tierOf(bot)).toBe('bronze')
        expect(await tierOf(next)).toBe('silver')
        expect(await league(app, bot.token)).toMatchObject({
          tier: 'bronze',
          lastWeek: { rank: 1, points: 54, outcome: 'stayed', review: 'held' },
        })
        expect(await league(app, next.token)).toMatchObject({
          lastWeek: { rank: 2, outcome: 'promoted' },
        })
        now += 3_600_000
        await runJobs(app)
        expect(held()).toHaveLength(1)
      })

      it('clearing gives the move up the place had earned, once', async () => {
        const { app, bot } = await heldWeek()
        const { held, code, decided, again } = await decide(bot.playerId, 'cleared')
        expect(held).toEqual([
          {
            week: SEASON,
            tier: 'bronze',
            username: expect.any(String),
            playerCode: code,
            rank: 1,
            points: 54,
            reasons: ['fast_answers'],
          },
        ])
        expect([decided, again]).toEqual([true, false])
        expect(await tierOf(bot)).toBe('silver')
        const view = await league(app, bot.token)
        expect(view).toMatchObject({ lastWeek: { outcome: 'promoted' } })
        expect('lastWeek' in view && view.lastWeek).not.toHaveProperty('review')
      })

      it('a held first place is a win only once it is cleared (ADR-0048)', async () => {
        const { bot } = await heldWeek()
        const wins = async () => (await owner.query('select player_id from league_win')).rows
        expect(await wins()).toEqual([])
        await decide(bot.playerId, 'cleared')
        expect(await wins()).toEqual([{ player_id: bot.playerId }])
      })

      it('upholding leaves the player where they were and says so', async () => {
        const { app, bot } = await heldWeek()
        expect((await decide(bot.playerId, 'upheld')).decided).toBe(true)
        expect(await tierOf(bot)).toBe('bronze')
        expect(await league(app, bot.token)).toMatchObject({
          lastWeek: { outcome: 'stayed', review: 'upheld' },
        })
        // The points of that week count nowhere else either (ADR-0037).
        await playDaily(app, bot.token, 3)
        await runJobs(app)
        expect(await league(app, bot.token)).toMatchObject({
          records: { allTime: [{ value: 3, daysPlayed: 1, you: true }, { value: 1 }] },
        })
      })
    })

    it('settles once after the week, moves people, and places the players of Monday in their new league', async () => {
      const app = await make()
      const players = []
      for (const [name, points] of [
        ['a', 9],
        ['b', 5],
        ['c', 0],
      ] as const) {
        const p = await leaguePlayer(app, name)
        await playDaily(app, p.token, points)
        players.push(p)
      }
      const [a, b, c] = players
      if (!a || !b || !c) throw new Error('three players')
      await runJobs(app)
      expect(table(await league(app, b.token)).map((s) => [s.points, s.you, s.outcome])).toEqual([
        [9, false, 'promoted'],
        [5, true, 'stayed'],
        [0, false, 'stayed'],
      ])

      // 00:05 on Monday: the week is over but not settled, so the new Daily waits for its place.
      now = Date.parse(`${NEXT_SEASON}T00:05:00Z`)
      await playDaily(app, a.token, 3)
      await runJobs(app)
      expect(await league(app, a.token)).toMatchObject({
        status: 'waiting',
        reason: 'placing',
        tier: 'bronze',
        lastWeek: null,
        // Ten minutes for the last Dailies to finish, then five for the job.
        resultsAt: `${NEXT_SEASON}T00:15:00.000Z`,
        lastTable: {
          final: false,
          tier: 'bronze',
          standings: [{ points: 9, you: true, outcome: 'promoted' }, { points: 5 }, { points: 0 }],
          records: { today: [{ value: 3, you: true }, { value: 0 }, { value: 0 }] },
        },
      })

      // The job looks every ten minutes, so nobody waits for the next full hour.
      now = Date.parse(`${NEXT_SEASON}T00:10:00Z`)
      await runJobs(app)
      const settled = await owner.query(
        'select * from league_member order by player_id, week_start',
      )
      expect(await league(app, a.token)).toMatchObject({
        status: 'active',
        tier: 'silver',
        week: { firstDate: NEXT_SEASON },
        standings: [{ points: 3, you: true }],
        lastWeek: { tier: 'bronze', rank: 1, points: 9, outcome: 'promoted' },
      })
      // Nobody has to play first to be on the new week's table.
      expect(await league(app, b.token)).toMatchObject({
        status: 'active',
        tier: 'bronze',
        week: { firstDate: NEXT_SEASON },
        standings: [{ points: 0, daysPlayed: 0 }, { points: 0 }],
        lastWeek: { rank: 2, points: 5, outcome: 'stayed' },
      })

      now += 3_600_000
      await runJobs(app)
      expect(
        (await owner.query('select * from league_member order by player_id, week_start')).rows,
      ).toEqual(settled.rows)
      expect(
        await one('select tier from league_player where player_id = $1', [a.playerId]),
      ).toEqual({ tier: 'silver' })
    })

    it('someone who has not played is on the table with 0, and the week changes nothing for them', async () => {
      const app = await make({ ACHIEVEMENTS_ENABLED: 'true' })
      const idle = await leaguePlayer(app, 'idle')
      const [a, b] = [await leaguePlayer(app, 'a'), await leaguePlayer(app, 'b')]
      await playDaily(app, a.token, 9)
      await playDaily(app, b.token, 5)
      expect(table(await league(app, a.token)).map((s) => [s.points, s.daysPlayed])).toEqual([
        [9, 1],
        [5, 1],
        [0, 0],
      ])
      // Two played: too few to win against or to move up from, whoever else has joined.
      now = Date.parse(`${NEXT_SEASON}T00:10:00Z`)
      await runJobs(app)
      expect(await one('select count(*)::int as n from league_win')).toEqual({ n: 0 })
      expect(await league(app, a.token)).toMatchObject({
        tier: 'bronze',
        lastWeek: { rank: 1, points: 9, outcome: 'stayed' },
      })
      // They are on the new table too, and aren't told how they came in a week they didn't play.
      const theirs = await league(app, idle.token)
      expect(theirs).toMatchObject({ status: 'active', lastWeek: null, firstWeek: false })
      expect(table(theirs)).toHaveLength(3)
      // The challenger is for finishing a week you played.
      const earned = await owner.query(
        `select player_id from player_achievement where achievement_id = 'the-challenger'`,
      )
      expect(earned.rows.map((r) => r.player_id).toSorted()).toEqual(
        [a.playerId, b.playerId].toSorted(),
      )
    })

    it('shows the medals a player chose to private leagues only, once chosen (ADR-0048 §8)', async () => {
      const app = await make({ ACHIEVEMENTS_ENABLED: 'true' })
      const a = await leaguePlayer(app, 'a')
      const b = await leaguePlayer(app, 'b')
      await playDaily(app, a.token, 9)
      await playDaily(app, b.token, 5)
      const made = PrivateLeague.parse(
        (await post(app, '/api/v1/private-leagues', {}, a.token)).json(),
      )
      await post(app, '/api/v1/private-leagues/join', { code: made.organiser?.code }, b.token)
      for (const id of ['medal-dailies-bronze', 'medal-dailies-gold', 'medal-film-bronze'])
        await owner.query('insert into player_achievement values ($1, $2, $3)', [
          a.playerId,
          id,
          new Date(T0),
        ])
      const show = (ids: string[], token?: string) =>
        app.inject({
          method: 'PUT',
          url: '/api/v1/me/medals/shown',
          headers: JSON_SAME_ORIGIN,
          payload: JSON.stringify({ ids }),
          ...cookies(token),
        })
      const url = `/api/v1/private-leagues/${made.id}`
      const seen = async (on = app) => (await get(on, url, b.token)).body
      const chosen = async () =>
        Achievements.parse((await get(app, '/api/v1/me/achievements', a.token)).json()).shownMedals

      expect(await seen()).not.toContain('"medals"')
      expect(await chosen()).toEqual([])
      expect((await show(['film', 'dailies'], a.token)).statusCode).toBe(204)
      expect(await chosen()).toEqual(['film', 'dailies'])
      const { boards, levels } = PrivateLeague.parse(JSON.parse(await seen()))
      for (const board of [boards.season, boards.today, boards.allTime, levels?.easy.average]) {
        expect(board?.find((r) => r.value > 5)?.medals).toEqual([
          { id: 'film', tier: 'bronze' },
          { id: 'dailies', tier: 'gold' },
        ])
        expect(board?.find((r) => r.you)?.medals).toBeUndefined()
      }
      // Never to strangers.
      await runJobs(app)
      expect((await get(app, '/api/v1/league', b.token)).body).not.toContain('"medals"')
      // Not while achievements are off.
      expect(await seen(await make())).not.toContain('"medals"')

      // Not one they haven't earned, one twice, four, or without an account.
      expect((await show(['film', 'science'], a.token)).statusCode).toBe(422)
      expect((await show(['film', 'film'], a.token)).statusCode).toBe(400)
      expect((await show(['film', 'dailies', 'art', 'music'], a.token)).statusCode).toBe(400)
      expect((await show(['film'])).statusCode).toBe(403)
      expect(await chosen()).toEqual(['film', 'dailies'])

      expect((await show([], a.token)).statusCode).toBe(204)
      expect(await seen()).not.toContain('"medals"')
    })

    it('settling awards the league achievements at once, and a win outlasts leaving (ADR-0048)', async () => {
      const app = await make({ ACHIEVEMENTS_ENABLED: 'true' })
      const a = await leaguePlayer(app, 'a')
      const b = await leaguePlayer(app, 'b')
      const c = await leaguePlayer(app, 'c')
      await playDaily(app, a.token, 9)
      await playDaily(app, b.token, 5)
      await playDaily(app, c.token, 1)
      await runJobs(app)
      now = Date.parse(`${NEXT_SEASON}T01:00:00Z`)
      await runJobs(app)
      const earned = async (playerId: string) =>
        (
          await owner.query<{ id: string }>(
            `select achievement_id as id from player_achievement
             where player_id = $1 and achievement_id in ('the-challenger', 'league-legend') order by 1`,
            [playerId],
          )
        ).rows.map((r) => r.id)
      expect(await earned(a.playerId)).toEqual(['league-legend', 'the-challenger'])
      expect(await earned(b.playerId)).toEqual(['the-challenger'])

      const wins = async () =>
        Achievements.parse(
          (await get(app, '/api/v1/me/achievements', a.token)).json(),
        ).medals?.find((m) => m.id === 'league-wins')?.count
      expect(await wins()).toBe(1)
      const left = await app.inject({
        method: 'DELETE',
        url: '/api/v1/league',
        headers: { 'sec-fetch-site': 'same-origin' },
        ...cookies(a.token),
      })
      expect(left.statusCode).toBe(204)
      expect(await one('select count(*)::int as n from league_member')).toEqual({ n: 4 })
      expect(await wins()).toBe(1)
    })

    it('December 2026 settles on its days before weeks began, and no day counts twice (ADR-0046)', async () => {
      const app = await make()
      now = Date.parse('2026-12-27T10:00:00Z')
      const players = []
      for (const [name, points] of [
        ['a', 9],
        ['b', 5],
        ['c', 1],
      ] as const) {
        const p = await leaguePlayer(app, name)
        await playDaily(app, p.token, points)
        players.push(p)
      }
      const [a, b] = players
      if (!a || !b) throw new Error('three players')
      await runJobs(app)
      expect(await league(app, a.token)).toMatchObject({ week: { firstDate: '2026-12-01' } })

      // b is ahead once Monday's points are in, but those belong to the new week.
      now = Date.parse('2026-12-28T00:05:00Z')
      await playDaily(app, b.token, 10)
      now = Date.parse('2026-12-28T01:00:00Z')
      await runJobs(app)
      expect(await league(app, a.token)).toMatchObject({
        status: 'active',
        standings: [{ points: 0, daysPlayed: 0, you: true }],
        tier: 'silver',
        week: { firstDate: '2026-12-28', lastDate: '2027-01-03' },
        lastWeek: { tier: 'bronze', rank: 1, points: 9, outcome: 'promoted' },
      })
      expect(await league(app, b.token)).toMatchObject({
        status: 'active',
        tier: 'bronze',
        standings: [{ points: 10, daysPlayed: 1, you: true }, { points: 0 }],
        lastWeek: { rank: 2, points: 5, outcome: 'stayed' },
      })
    })

    it('someone who joined after a week ended was not in it, whatever league they were put in', async () => {
      const app = await make()
      now = Date.parse('2026-12-27T10:00:00Z')
      const a = await leaguePlayer(app, 'a')
      await playDaily(app, a.token, 9)
      await runJobs(app)
      expect(await league(app, a.token)).toMatchObject({ firstWeek: true })

      // On 28 December the monthly server still put new players in December's league.
      now = Date.parse('2026-12-28T00:05:00Z')
      const b = await leaguePlayer(app, 'b')
      await owner.query(
        `insert into league_member (player_id, week_start, group_id, placed_at)
         select $1, week_start, group_id, placed_at from league_member where player_id = $2`,
        [b.playerId, a.playerId],
      )
      now = Date.parse('2026-12-28T01:00:00Z')
      await playDaily(app, b.token, 4)
      await runJobs(app)
      expect(await league(app, b.token)).toMatchObject({
        status: 'active',
        firstWeek: true,
        lastWeek: null,
      })
      expect(await league(app, a.token)).toMatchObject({
        firstWeek: false,
        lastWeek: { rank: 1, points: 9 },
      })
    })

    it('a Daily started on the last day and finished after midnight counts to the old week', async () => {
      const app = await make()
      const p = await leaguePlayer(app, 'a')
      now = Date.parse('2027-01-10T23:59:30Z')
      const started = await post(
        app,
        '/api/v1/rounds',
        { mode: 'daily', difficulty: 'easy' },
        p.token,
      )
      const { roundId } = RoundView.parse(started.json())
      now += 60_000
      const act = (body: unknown) => post(app, `/api/v1/rounds/${roundId}/actions`, body, p.token)
      await act({ type: 'SUBMIT', position: 0, text: rank(8) })
      await act({ type: 'FINISH' })
      await runJobs(app)
      now = Date.parse(`${NEXT_SEASON}T01:00:00Z`)
      await runJobs(app)
      expect(await league(app, p.token)).toMatchObject({
        status: 'active',
        standings: [{ points: 0 }],
        lastWeek: { points: 8, rank: 1 },
      })
    })

    describe('typed names (ADR-0041)', () => {
      const choose = (app: FastifyInstance, username: string, token?: string) =>
        app.inject({
          method: 'PUT',
          url: '/api/v1/me/name',
          headers: JSON_SAME_ORIGIN,
          payload: JSON.stringify({ username }),
          ...cookies(token),
        })
      const report = (app: FastifyInstance, username: string, token?: string) =>
        post(app, '/api/v1/league/name-reports', { username }, token)
      const nameOf = async (app: FastifyInstance, token: string) =>
        (await me(app, token)).profile.username
      const type = (res: { json: () => unknown }) => (res.json() as { type: string }).type
      const reportable = (v: LeagueView) => (v.status === 'active' ? v.reportableNames : undefined)

      it('saves a signed-in player’s name; refuses guests, bad names and taken ones', async () => {
        const app = await make()
        const g = await guest(app)
        const before = await nameOf(app, g.token)
        expect(type(await choose(app, 'QuizFox7', g.token))).toBe('registration_required')
        expect((await choose(app, 'QuizFox7')).statusCode).toBe(403)
        expect(await nameOf(app, g.token)).toBe(before)

        const [a, b] = [await leaguePlayer(app, 'a'), await leaguePlayer(app, 'b')]
        const saved = await choose(app, 'QuizFox7', a.token)
        expect(saved.statusCode).toBe(200)
        expect(saved.headers['cache-control']).toBe('no-store')
        expect(MeResponse.parse(saved.json()).profile.username).toBe('QuizFox7')
        const kept = await nameOf(app, b.token)
        const taken = await choose(app, 'quizfox7', b.token)
        expect([taken.statusCode, type(taken)]).toEqual([409, 'username_taken'])
        const rude = await choose(app, 'Sh1tHead', b.token)
        expect([rude.statusCode, type(rude)]).toEqual([422, 'name_not_allowed'])
        expect(rude.body.toLowerCase()).not.toContain('sh1t')
        expect((await choose(app, 'Emma2014', b.token)).statusCode).toBe(400)
        expect(await nameOf(app, b.token)).toBe(kept)
        // Changing only the capitals of one's own name is fine, and so is going back to a made-up one.
        expect((await choose(app, 'QUIZFOX7', a.token)).statusCode).toBe(200)
        expect((await post(app, '/api/v1/me/name', {}, a.token)).statusCode).toBe(200)
        expect(await nameOf(app, a.token)).toMatch(/^([A-Z][a-z]+){2}\d{2,4}$/)
      })

      it('a report from the same league replaces the name at once, for good', async () => {
        const app = await make()
        const [a, b] = [await leaguePlayer(app, 'a'), await leaguePlayer(app, 'b')]
        await playDaily(app, a.token, 5)
        await playDaily(app, b.token, 4)
        await runJobs(app)
        expect(reportable(await league(app, a.token))).toEqual([])
        await choose(app, 'QuizFox7', b.token)
        expect(reportable(await league(app, a.token))).toEqual(['QuizFox7'])
        expect(reportable(await league(app, b.token))).toEqual([])

        expect((await report(app, 'QuizFox7', a.token)).statusCode).toBe(204)
        expect(await nameOf(app, b.token)).toMatch(/^([A-Z][a-z]+){2}\d{2,4}$/)
        expect(type(await choose(app, 'quizFOX7', b.token))).toBe('name_not_allowed')
        expect((await choose(app, 'OtherFox7', b.token)).statusCode).toBe(200)
        const exported = PlayerExport.parse((await get(app, '/api/v1/me/export', b.token)).json())
        expect(exported.tables.name_report).toMatchObject([{ name: 'quizfox7' }])
        // Someone else may still use it.
        expect((await choose(app, 'QuizFox7', a.token)).statusCode).toBe(200)
      })

      it("a name on last week's table can be reported while it is shown", async () => {
        const app = await make({ RATE_LIMIT_NAME_REPORT_PER_DAY: '10' })
        const [a, b] = [await leaguePlayer(app, 'a'), await leaguePlayer(app, 'b')]
        await playDaily(app, a.token, 5)
        await playDaily(app, b.token, 4)
        await runJobs(app)
        await choose(app, 'QuizFox7', b.token)
        now = Date.parse(`${NEXT_SEASON}T00:05:00Z`)
        expect(await league(app, a.token)).toMatchObject({
          status: 'waiting',
          lastTable: { reportableNames: ['QuizFox7'] },
        })
        expect((await report(app, 'QuizFox7', a.token)).statusCode).toBe(204)
        expect(await nameOf(app, b.token)).toMatch(/^([A-Z][a-z]+){2}\d{2,4}$/)
      })

      it('nobody can report a name they cannot see, a made-up one or their own', async () => {
        const app = await make({ RATE_LIMIT_NAME_REPORT_PER_DAY: '10' })
        const [a, b] = [await leaguePlayer(app, 'a'), await leaguePlayer(app, 'b')]
        const outsider = await signIn(app, 'c')
        await playDaily(app, a.token, 5)
        await playDaily(app, b.token, 4)
        await runJobs(app)
        const madeUp = await nameOf(app, a.token)
        await choose(app, 'QuizFox7', b.token)
        expect((await report(app, 'QuizFox7', outsider.token)).statusCode).toBe(204)
        expect((await report(app, 'QuizFox7', b.token)).statusCode).toBe(204)
        expect((await report(app, madeUp, b.token)).statusCode).toBe(204)
        expect((await report(app, 'QuizFox7')).statusCode).toBe(403)
        expect((await report(app, 'QuizFox7', (await guest(app)).token)).statusCode).toBe(403)
        expect(await nameOf(app, b.token)).toBe('QuizFox7')
        expect(await nameOf(app, a.token)).toBe(madeUp)
      })

      it('three reported names in 90 days mean made-up names only, and reports have a daily limit', async () => {
        const app = await make({ RATE_LIMIT_NAME_REPORT_PER_DAY: '3' })
        const [a, b] = [await leaguePlayer(app, 'a'), await leaguePlayer(app, 'b')]
        await playDaily(app, a.token, 5)
        await playDaily(app, b.token, 4)
        await runJobs(app)
        for (const name of ['FoxOne', 'FoxTwo', 'FoxThree']) {
          expect((await choose(app, name, b.token)).statusCode).toBe(200)
          expect((await report(app, name, a.token)).statusCode).toBe(204)
        }
        expect((await report(app, 'FoxThree', a.token)).statusCode).toBe(429)
        const off = await choose(app, 'FoxFour', b.token)
        expect([off.statusCode, type(off)]).toEqual([403, 'made_up_names_only'])
        expect((await post(app, '/api/v1/me/name', {}, b.token)).statusCode).toBe(200)
        now += 91 * DAY
        expect((await choose(app, 'FoxFour', b.token)).statusCode).toBe(200)
        expect(type(await choose(app, 'FoxOne', b.token))).toBe('name_not_allowed')
      })
    })

    it('leaving, and deleting the player, take them off the board; the export has their league rows', async () => {
      const app = await make()
      const a = await leaguePlayer(app, 'a')
      const b = await leaguePlayer(app, 'b')
      await playDaily(app, a.token, 5)
      await playDaily(app, b.token, 4)
      await runJobs(app)
      const exported = PlayerExport.parse((await get(app, '/api/v1/me/export', a.token)).json())
      expect(exported.tables.league_member).toHaveLength(1)
      expect(exported.tables.account).toMatchObject([{ provider_subject: 'a' }])
      const del = (url: string, token: string) =>
        app.inject({
          method: 'DELETE',
          url,
          headers: { 'sec-fetch-site': 'same-origin' },
          ...cookies(token),
        })
      expect((await del('/api/v1/league', a.token)).statusCode).toBe(204)
      expect(await league(app, a.token)).toMatchObject({ status: 'not-joined' })
      expect(table(await league(app, b.token))).toHaveLength(1)
      expect((await del('/api/v1/me', b.token)).statusCode).toBe(204)
      expect(await one('select count(*)::int as n from league_member')).toEqual({ n: 0 })
      expect(await one('select count(*)::int as n from account')).toEqual({ n: 1 })
    })
  })

  describe('private leagues (ADR-0040)', () => {
    const URL_ = '/api/v1/private-leagues'
    const player = async (app: FastifyInstance, name: string) => {
      const { token = '' } = await signIn(app, name)
      const { playerId, profile } = await me(app, token)
      return { token, playerId, name: profile.username }
    }
    const create = async (app: FastifyInstance, token: string) => {
      const res = await post(app, URL_, {}, token)
      expect(res.statusCode).toBe(200)
      return PrivateLeague.parse(res.json())
    }
    const joinWith = (app: FastifyInstance, token: string, code: string) =>
      post(app, `${URL_}/join`, { code }, token)
    const open = async (app: FastifyInstance, token: string, id: string) =>
      PrivateLeague.parse((await get(app, `${URL_}/${id}`, token)).json())
    const list = async (app: FastifyInstance, token?: string) =>
      PrivateLeagueList.parse((await get(app, URL_, token)).json())
    const del = (app: FastifyInstance, url: string, token: string) =>
      app.inject({
        method: 'DELETE',
        url,
        headers: { 'sec-fetch-site': 'same-origin' },
        ...cookies(token),
      })
    const codeOf = (l: PrivateLeague) => l.organiser?.code ?? ''
    const seen = (rows: PrivateLeague['boards']['season']) =>
      rows.map((r) => [r.username, r.value, r.daysPlayed])

    it('needs an account, and a read never creates a player', async () => {
      const app = await make()
      expect(await list(app)).toEqual({ status: 'sign-in' })
      expect(await one('select count(*)::int as n from player')).toEqual({ n: 0 })
      const g = await guest(app)
      expect(await list(app, g.token)).toEqual({ status: 'sign-in' })
      for (const res of [
        await post(app, URL_, {}, g.token),
        await joinWith(app, g.token, '22223333'),
      ])
        expect(res.statusCode).toBe(403)
      const off = await make({ LEAGUES_ENABLED: 'false' })
      expect(await list(off)).toEqual({ status: 'off' })
      expect((await post(off, URL_, {}, g.token)).statusCode).toBe(404)
    })

    it('friends join with the invite and share one table', async () => {
      const app = await make()
      const [ann, bob, eve] = [
        await player(app, 'ann'),
        await player(app, 'bob'),
        await player(app, 'eve'),
      ]
      const made = await create(app, ann.token)
      expect(made.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
      const ask = (code: string, token = bob.token) => post(app, `${URL_}/invite`, { code }, token)
      const invite = await ask(codeOf(made))
      expect(PrivateLeagueInvite.parse(invite.json())).toEqual({
        name: made.name,
        players: 1,
        full: false,
        joinedId: null,
      })
      // Who is in it is for the players in it.
      expect(invite.body).not.toContain(ann.name)
      expect((await get(app, `${URL_}/${made.id}`, eve.token)).statusCode).toBe(404)
      expect((await ask('22223333')).json()).toMatchObject({ type: 'invite_not_found' })
      expect((await ask('AAAA')).statusCode).toBe(400)

      const joined = PrivateLeague.parse((await joinWith(app, bob.token, codeOf(made))).json())
      expect(joined).toMatchObject({ id: made.id, organiser: null })
      expect((await joinWith(app, bob.token, codeOf(made))).statusCode).toBe(200)
      expect((await ask(codeOf(made))).json()).toMatchObject({ joinedId: made.id, players: 2 })

      await playDaily(app, ann.token, 5)
      await playDaily(app, bob.token, 9)
      now = T0 + DAY
      await playDaily(app, ann.token, 8)
      const { boards } = await open(app, bob.token, made.id)
      expect(seen(boards.season)).toEqual([
        [ann.name, 13, 2],
        [bob.name, 9, 1],
      ])
      expect(seen(boards.today)).toEqual([
        [ann.name, 8, 1],
        [bob.name, 0, 0],
      ])
      expect(seen(boards.allTime)).toEqual(seen(boards.season))
      expect(seen(boards.average)).toEqual([
        [bob.name, 9, 1],
        [ann.name, 6.5, 2],
      ])
      expect(boards.season.map((r) => r.you)).toEqual([false, true])
      expect(await list(app, bob.token)).toEqual({
        status: 'ready',
        leagues: [{ id: made.id, name: made.name, players: 2, rank: 2 }],
      })
      // No player id is in anything sent.
      const body = (await get(app, `${URL_}/${made.id}`, ann.token)).body
      for (const p of [ann, bob]) expect(body).not.toContain(p.playerId)
    })

    it('ranks every view by one difficulty too (ADR-0046)', async () => {
      const app = await make()
      const [ann, bob] = [await player(app, 'ann'), await player(app, 'bob')]
      const made = await create(app, ann.token)
      await joinWith(app, bob.token, codeOf(made))
      await playDaily(app, ann.token, 5, 'easy')
      await playDaily(app, bob.token, 9, 'hard')
      now = T0 + DAY
      await playDaily(app, ann.token, 8, 'easy')
      await playDaily(app, bob.token, 2, 'easy')
      const { levels, boards } = await open(app, ann.token, made.id)
      if (!levels) throw new Error('expected levels')
      expect(seen(boards.season)).toEqual([
        [ann.name, 13, 2],
        [bob.name, 11, 2],
      ])
      expect(seen(levels.easy.season)).toEqual([
        [ann.name, 13, 2],
        [bob.name, 2, 1],
      ])
      expect(seen(levels.easy.today)).toEqual([
        [ann.name, 8, 1],
        [bob.name, 2, 1],
      ])
      expect(seen(levels.easy.average)).toEqual([
        [ann.name, 6.5, 2],
        [bob.name, 2, 1],
      ])
      expect(seen(levels.hard.allTime)).toEqual([
        [bob.name, 9, 1],
        [ann.name, 0, 0],
      ])
      expect(seen(levels.hard.today).map(([, ...r]) => r)).toEqual([
        [0, 0],
        [0, 0],
      ])
      // Past the week, the points stay in All time only.
      now = Date.parse(`${NEXT_SEASON}T10:00:00Z`)
      const later = (await open(app, ann.token, made.id)).levels
      expect(seen(later?.easy.season ?? []).map(([, ...r]) => r)).toEqual([
        [0, 0],
        [0, 0],
      ])
      expect(seen(later?.easy.allTime ?? [])[0]).toEqual([ann.name, 13, 2])
    })

    it('starting a private league, or accepting an invite, joins the main league too, once', async () => {
      const app = await make()
      const [ann, bob, cat] = [
        await player(app, 'ann'),
        await player(app, 'bob'),
        await player(app, 'cat'),
      ]
      const code = codeOf(await create(app, ann.token))
      // Starting one does the same.
      expect(await league(app, ann.token)).toMatchObject({
        status: 'active',
        standings: [{ username: ann.name, points: 0 }],
      })
      expect((await joinWith(app, bob.token, '22223333')).statusCode).toBe(404)
      expect((await league(app, bob.token)).status).toBe('not-joined')
      expect((await joinWith(app, bob.token, code)).statusCode).toBe(200)
      expect(table(await league(app, bob.token)).map((s) => s.points)).toEqual([0, 0])

      // A Daily played just before accepting counts, and gives a place at once.
      await playDaily(app, cat.token, 9)
      expect((await joinWith(app, cat.token, code)).statusCode).toBe(200)
      expect(await league(app, cat.token)).toMatchObject({
        status: 'active',
        standings: [{ username: cat.name, points: 9 }, { points: 0 }, { points: 0 }],
      })

      // Leaving the main league keeps the private one, and opening the invite again doesn't undo it.
      expect((await del(app, '/api/v1/league', bob.token)).statusCode).toBe(204)
      expect((await joinWith(app, bob.token, code)).statusCode).toBe(200)
      expect((await league(app, bob.token)).status).toBe('not-joined')
      expect(await list(app, bob.token)).toMatchObject({ leagues: [{ players: 3 }] })
    })

    it('starts again each week, and keeps all time; days before joining never count', async () => {
      const app = await make()
      const [ann, bob] = [await player(app, 'ann'), await player(app, 'bob')]
      const made = await create(app, ann.token)
      await playDaily(app, ann.token, 5)
      await playDaily(app, bob.token, 9)
      now = Date.parse(`${NEXT_SEASON}T10:00:00Z`)
      await joinWith(app, bob.token, codeOf(made))
      await playDaily(app, bob.token, 3)
      const { boards, week } = await open(app, ann.token, made.id)
      expect(week).toMatchObject({ firstDate: NEXT_SEASON, lastDate: '2027-01-17' })
      expect(seen(boards.season)).toEqual([
        [bob.name, 3, 1],
        [ann.name, 0, 0],
      ])
      expect(seen(boards.allTime)).toEqual([
        [ann.name, 5, 1],
        [bob.name, 3, 1],
      ])
    })

    it('only the organiser gets the code and can remove a player, who needs a new invite to return', async () => {
      const app = await make()
      const [ann, bob, cat] = [
        await player(app, 'ann'),
        await player(app, 'bob'),
        await player(app, 'cat'),
      ]
      const made = await create(app, ann.token)
      for (const p of [bob, cat]) await joinWith(app, p.token, codeOf(made))
      const { organiser } = await open(app, ann.token, made.id)
      expect(organiser?.members.map((m) => m.username)).toEqual([bob.name, cat.name])
      const bobs = `${URL_}/${made.id}/members/${organiser?.members[0]?.memberId}`
      for (const res of [
        await del(app, bobs, cat.token),
        await post(app, `${URL_}/${made.id}/invite`, {}, cat.token),
        await post(app, `${URL_}/${made.id}/name`, { name: 'Quiet Owls' }, cat.token),
      ])
        expect(res.json()).toMatchObject({ status: 403, type: 'not_organiser' })

      const after = PrivateLeague.parse((await del(app, bobs, ann.token)).json())
      expect(after.organiser?.members.map((m) => m.username)).toEqual([cat.name])
      expect(codeOf(after)).not.toBe(codeOf(made))
      expect((await get(app, `${URL_}/${made.id}`, bob.token)).statusCode).toBe(404)
      expect((await joinWith(app, bob.token, codeOf(made))).statusCode).toBe(404)
      expect((await joinWith(app, bob.token, codeOf(after))).statusCode).toBe(200)

      const fresh = PrivateLeague.parse(
        (await post(app, `${URL_}/${made.id}/invite`, {}, ann.token)).json(),
      )
      expect(codeOf(fresh)).not.toBe(codeOf(after))
      const renamed = PrivateLeague.parse(
        (await post(app, `${URL_}/${made.id}/name`, { name: 'Friday Club' }, ann.token)).json(),
      )
      expect(renamed.name).toBe('Friday Club')
    })

    it('takes a typed league name, refuses one that is not allowed, and lets a member report it', async () => {
      const app = await make()
      const [ann, bob] = [await player(app, 'ann'), await player(app, 'bob')]
      const named = PrivateLeague.parse(
        (await post(app, URL_, { name: 'Our Friday club' }, ann.token)).json(),
      )
      expect(named.name).toBe('Our Friday club')

      const refused = await post(app, URL_, { name: 'Fuck Off' }, ann.token)
      expect(refused.json()).toMatchObject({ status: 422, type: 'name_not_allowed' })
      const messy = await post(app, `${URL_}/${named.id}/name`, { name: 'Dot  com!' }, ann.token)
      expect(messy.statusCode).toBe(400)
      expect(
        (await post(app, `${URL_}/${named.id}/name`, { name: 'Ca nt' }, ann.token)).statusCode,
      ).toBe(200)

      await joinWith(app, bob.token, codeOf(named))
      expect((await post(app, `${URL_}/${named.id}/report-name`, {}, bob.token)).statusCode).toBe(
        204,
      )
      const after = PrivateLeague.parse((await get(app, `${URL_}/${named.id}`, bob.token)).json())
      expect(after.name).not.toBe('Ca nt')
      expect(after.name).toMatch(/^[A-Za-z]+ [A-Za-z]+$/)
    })

    it('passes to the longest member when the organiser goes, and goes with the last player', async () => {
      const app = await make()
      const [ann, bob, cat] = [
        await player(app, 'ann'),
        await player(app, 'bob'),
        await player(app, 'cat'),
      ]
      const made = await create(app, ann.token)
      for (const p of [bob, cat]) await joinWith(app, p.token, codeOf(made))
      const mine = `${URL_}/${made.id}/membership`
      expect((await del(app, mine, ann.token)).statusCode).toBe(204)
      expect((await del(app, mine, ann.token)).statusCode).toBe(204)
      expect((await open(app, bob.token, made.id)).organiser).not.toBeNull()
      // Deleting the account does the same.
      expect((await del(app, '/api/v1/me', bob.token)).statusCode).toBe(204)
      expect((await open(app, cat.token, made.id)).organiser?.members).toEqual([])
      await del(app, mine, cat.token)
      expect(await one('select count(*)::int as n from private_league')).toEqual({ n: 0 })

      const left = await create(app, cat.token)
      await del(app, '/api/v1/me', cat.token)
      expect((await joinWith(app, ann.token, codeOf(left))).statusCode).toBe(404)
      await runJobs(app)
      expect(await one('select count(*)::int as n from private_league')).toEqual({ n: 0 })
    })

    it('holds a set number of players, also when two race for the last place, and a player only so many leagues', async () => {
      const app = await make()
      const [ann, bob, cat] = [
        await player(app, 'ann'),
        await player(app, 'bob'),
        await player(app, 'cat'),
      ]
      const made = await create(app, ann.token)
      for (let i = 0; i < PRIVATE_LEAGUE_SIZE - 2; i++) {
        const id = randomUUID()
        const code = id.replaceAll('-', '').slice(0, 8).toUpperCase()
        await owner.query(`insert into player values ($1, 'registered', null, $2, $2)`, [
          id,
          new Date(T0),
        ])
        await owner.query(
          'insert into player_profile (player_id, username, player_code, updated_at) values ($1, $2, $3, $4)',
          [id, `Extra${i}`, code, new Date(T0)],
        )
        await owner.query(
          'insert into private_league_member (id, league_id, player_id, joined_date) values ($1, $2, $3, $4)',
          [randomUUID(), made.id, id, FIRST_DAY],
        )
      }
      const raced = await Promise.all([bob, cat].map((p) => joinWith(app, p.token, codeOf(made))))
      expect(raced.map((r) => r.statusCode).sort()).toEqual([200, 409])
      for (let i = 1; i < PRIVATE_LEAGUES_PER_PLAYER; i++) await create(app, ann.token)
      expect((await post(app, URL_, {}, ann.token)).json()).toMatchObject({
        status: 409,
        type: 'too_many_leagues',
      })
    })

    it('reports a typed name only on a board the reporter shares, and the player gets a made-up one', async () => {
      const app = await make()
      const [ann, bob, cat] = [
        await player(app, 'ann'),
        await player(app, 'bob'),
        await player(app, 'cat'),
      ]
      const made = await create(app, ann.token)
      await joinWith(app, bob.token, codeOf(made))
      await owner.query(`update player_profile set username = 'Bobby' where player_id = $1`, [
        bob.playerId,
      ])
      await owner.query(`update player_profile set username = 'Catty' where player_id = $1`, [
        cat.playerId,
      ])
      const seenBy = await open(app, ann.token, made.id)
      expect(seenBy.reportableNames).toEqual(['Bobby'])
      // Cat shares no league with Ann: nothing happens.
      const other = await post(app, `${URL_}/name-reports`, { username: 'Catty' }, ann.token)
      expect(other.statusCode).toBe(204)
      expect(
        await one('select username from player_profile where player_id = $1', [cat.playerId]),
      ).toEqual({
        username: 'Catty',
      })
      const report = await post(app, `${URL_}/name-reports`, { username: 'Bobby' }, ann.token)
      expect(report.statusCode).toBe(204)
      const after = await one<{ username: string }>(
        'select username from player_profile where player_id = $1',
        [bob.playerId],
      )
      expect(after?.username).not.toBe('Bobby')
      expect((await open(app, ann.token, made.id)).reportableNames).toEqual([])
      const g = await guest(app)
      expect(
        (await post(app, `${URL_}/name-reports`, { username: 'Bobby' }, g.token)).statusCode,
      ).toBe(403)
    })

    describe('a name for each league (ADR-0042)', () => {
      const MADE_UP = /^([A-Z][a-z]+){2}\d{2,4}$/
      const choose = (app: FastifyInstance, token: string, username: string, in_?: string) =>
        app.inject({
          method: 'PUT',
          url: '/api/v1/me/name',
          headers: JSON_SAME_ORIGIN,
          payload: JSON.stringify({ username, ...(in_ && { league: in_ }) }),
          ...cookies(token),
        })
      const shuffle = (app: FastifyInstance, token: string, in_?: string) =>
        post(app, '/api/v1/me/name', in_ ? { league: in_ } : {}, token)
      const names = async (app: FastifyInstance, token: string) => {
        const { username, privateName } = (await me(app, token)).profile
        return [username, privateName]
      }
      /** Ann's private league with Bob in it; both have played, so they share a main league too. */
      const together = async (app: FastifyInstance) => {
        const [ann, bob] = [await player(app, 'ann'), await player(app, 'bob')]
        const made = await create(app, ann.token)
        await joinWith(app, bob.token, codeOf(made))
        await playDaily(app, ann.token, 5)
        await playDaily(app, bob.token, 4)
        await runJobs(app)
        const main = async () => {
          const v = await league(app, ann.token)
          if (v.status !== 'active') throw new Error(v.status)
          return v
        }
        return { ann, bob, made, main, inPrivate: () => open(app, ann.token, made.id) }
      }

      it('shows the private name in private leagues and the other in the main league', async () => {
        const app = await make()
        const { bob, main, inPrivate } = await together(app)
        expect(await names(app, bob.token)).toEqual([bob.name, bob.name])
        expect((await choose(app, bob.token, 'Bobby', 'private')).statusCode).toBe(200)
        expect(await names(app, bob.token)).toEqual([bob.name, 'Bobby'])

        const league_ = await inPrivate()
        expect(league_.boards.season.map((r) => r.username)).toContain('Bobby')
        expect(league_.organiser?.members.map((m) => m.username)).toEqual(['Bobby'])
        expect(league_.reportableNames).toEqual(['Bobby'])
        expect(JSON.stringify(league_)).not.toContain(bob.name)
        const board = await main()
        expect(board.standings.map((r) => r.username)).toContain(bob.name)
        expect(board.reportableNames).toEqual([])
        expect(JSON.stringify(board)).not.toContain('Bobby')
      })

      it('changing the main league name leaves the private one as it was', async () => {
        const app = await make()
        const bob = await player(app, 'bob')
        await owner.query(`update player_profile set username = 'Bobby' where player_id = $1`, [
          bob.playerId,
        ])
        expect((await shuffle(app, bob.token)).statusCode).toBe(200)
        expect(await names(app, bob.token)).toEqual([expect.stringMatching(MADE_UP), 'Bobby'])
        expect((await choose(app, bob.token, 'QuizFox7', 'main')).statusCode).toBe(200)
        expect(await names(app, bob.token)).toEqual(['QuizFox7', 'Bobby'])
        expect((await shuffle(app, bob.token, 'private')).statusCode).toBe(200)
        expect(await names(app, bob.token)).toEqual(['QuizFox7', expect.stringMatching(MADE_UP)])
      })

      it('a name belongs to one player, whichever league it is for', async () => {
        const app = await make()
        const [ann, bob] = [await player(app, 'ann'), await player(app, 'bob')]
        await choose(app, ann.token, 'QuizFox7', 'private')
        for (const which of ['main', 'private'])
          expect((await choose(app, bob.token, 'quizfox7', which)).json()).toMatchObject({
            status: 409,
            type: 'username_taken',
          })
        await choose(app, ann.token, 'OtherFox', 'main')
        expect((await choose(app, bob.token, 'OtherFox', 'private')).statusCode).toBe(409)
        // Her own name in the other league is hers to use.
        expect((await choose(app, ann.token, 'QuizFox7', 'main')).statusCode).toBe(200)
        expect(await names(app, ann.token)).toEqual(['QuizFox7', 'QuizFox7'])
        expect((await choose(app, bob.token, 'Sh1tHead', 'private')).statusCode).toBe(422)
      })

      it('a report replaces the name only where the reporter could see it', async () => {
        const app = await make({ RATE_LIMIT_NAME_REPORT_PER_DAY: '10' })
        const { ann, bob } = await together(app)
        await choose(app, bob.token, 'QuizFox7', 'main')
        await choose(app, bob.token, 'Bobby', 'private')
        // Each name is unknown to the other league.
        await post(app, `${URL_}/name-reports`, { username: 'QuizFox7' }, ann.token)
        await post(app, '/api/v1/league/name-reports', { username: 'Bobby' }, ann.token)
        expect(await names(app, bob.token)).toEqual(['QuizFox7', 'Bobby'])

        await post(app, `${URL_}/name-reports`, { username: 'Bobby' }, ann.token)
        expect(await names(app, bob.token)).toEqual(['QuizFox7', expect.stringMatching(MADE_UP)])
        for (const which of ['main', 'private'])
          expect((await choose(app, bob.token, 'Bobby', which)).statusCode).toBe(422)

        // The same name in both goes from both.
        await choose(app, bob.token, 'QuizFox7', 'private')
        await post(app, '/api/v1/league/name-reports', { username: 'QuizFox7' }, ann.token)
        const after = await names(app, bob.token)
        for (const name of after) expect(name).toMatch(MADE_UP)
      })

      it('a name used for both is reported in the main league without a private name set', async () => {
        const app = await make()
        const { ann, bob, inPrivate } = await together(app)
        await owner.query(`update player_profile set username = 'Bobby' where player_id = $1`, [
          bob.playerId,
        ])
        await post(app, '/api/v1/league/name-reports', { username: 'Bobby' }, ann.token)
        expect((await inPrivate()).reportableNames).toEqual([])
      })

      it('the migration adds private league players to the main league, hiding typed names there', async () => {
        const app = await make()
        const [ann, bob, cat, dan] = [
          await player(app, 'ann'),
          await player(app, 'bob'),
          await player(app, 'cat'),
          await player(app, 'dan'),
        ]
        const made = await create(app, ann.token)
        for (const p of [bob, cat]) await joinWith(app, p.token, codeOf(made))
        // Ann and Cat are only in the private league, as before this change. Bob chose his name for both.
        await owner.query('delete from league_player where player_id = any($1)', [
          [ann.playerId, cat.playerId],
        ])
        for (const [p, name] of [
          [ann, 'Annie'],
          [bob, 'Bobby'],
          [dan, 'Danny'],
        ] as const)
          await owner.query('update player_profile set username = $2 where player_id = $1', [
            p.playerId,
            name,
          ])
        const migration = readFileSync(
          new URL('../../migrations/0044_private_players_join_main.sql', import.meta.url),
          'utf8',
        )
        // Twice: running it again changes nothing.
        await owner.query(migration)
        const once = await names(app, ann.token)
        await owner.query(migration)
        expect(await names(app, ann.token)).toEqual(once)
        expect(once).toEqual([expect.stringMatching(MADE_UP), 'Annie'])
        expect(await names(app, bob.token)).toEqual(['Bobby', 'Bobby'])
        expect(await names(app, cat.token)).toEqual([cat.name, cat.name])
        expect(await names(app, dan.token)).toEqual(['Danny', 'Danny'])
        for (const [p, status] of [
          [ann, 'waiting'],
          [bob, 'active'],
          [cat, 'waiting'],
          [dan, 'not-joined'],
        ] as const)
          expect((await league(app, p.token)).status).toBe(status)
      })
    })
  })
})

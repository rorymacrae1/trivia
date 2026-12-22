import { createHmac, randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { MeResponse, Problem } from '@t10/contracts'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { runMigrations } from '../../src/platform/migrate'
import { SESSION_COOKIE } from '../../src/modules/identity'

const templateUrl = inject('databaseUrl')

const T0 = Date.parse('2026-12-09T10:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const COOKIE_ATTRS = 'Path=/; HttpOnly; Secure; SameSite=Lax'
const MAX_AGE_400_DAYS = 400 * 86_400
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }

describe.skipIf(templateUrl === null)('guest identity and sessions (Postgres, as t10_app)', () => {
  let admin: pg.Client
  let owner: pg.Client
  let dbName: string
  let role: string
  let appUrl: string
  let now = T0
  const apps: FastifyInstance[] = []

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `identity_${suffix}`
    role = `t10_app_id_${suffix.slice(0, 12)}`
    admin = new pg.Client({ connectionString: templateUrl ?? undefined })
    await admin.connect()
    await admin.query(`create database ${dbName}`)
    const url = new URL(templateUrl ?? '')
    url.pathname = `/${dbName}`
    await runMigrations(url.toString())
    owner = new pg.Client({ connectionString: url.toString() })
    await owner.connect()
    // The API runs as the least-privilege role, so these tests also prove the 0005 grants suffice.
    await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
    url.username = role
    url.password = 'it-only'
    appUrl = url.toString()
  })

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()))
    await owner.query('truncate player cascade')
    now = T0
  })

  afterAll(async () => {
    await owner.end()
    await admin.query(`drop database ${dbName} with (force)`)
    await admin.query(`drop role ${role}`)
    await admin.end()
  })

  async function make(env: Record<string, string> = {}): Promise<FastifyInstance> {
    const app = await buildApp({
      config: loadConfig({
        NODE_ENV: 'test',
        // Background tickers off: tests drive sweeps and job passes directly.
        ROUND_SWEEP_INTERVAL_MS: '0',
        JOB_POLL_INTERVAL_MS: '0',
        DATABASE_URL: appUrl,
        SESSION_TOKEN_PEPPER: PEPPER,
        ...env,
      }),
      clock: { now: () => now },
      logger: false,
    })
    // No player write endpoint ships in M5c part 1; this stands in for one (start round, profile update).
    app.post('/api/v1/__write', async (request, reply) => app.identity.ensurePlayer(request, reply))
    apps.push(app)
    return app
  }

  const write = (
    app: FastifyInstance,
    token?: string,
    headers: Record<string, string> = JSON_SAME_ORIGIN,
  ) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/__write',
      headers,
      payload: '{}',
      ...(token ? { cookies: { [SESSION_COOKIE]: token } } : {}),
    })
  const me = (app: FastifyInstance, token?: string) =>
    app.inject({
      method: 'GET',
      url: '/api/v1/me',
      ...(token ? { cookies: { [SESSION_COOKIE]: token } } : {}),
    })

  function sessionCookie(res: { headers: Record<string, unknown> }): {
    value: string
    maxAge: number
    raw: string
  } {
    const raw = res.headers['set-cookie']
    expect(typeof raw).toBe('string')
    const match = /^__Host-t10_sid=([^;]*); Max-Age=(\d+); (.*)$/.exec(String(raw))
    expect(match).not.toBeNull()
    return { value: match?.[1] ?? '', maxAge: Number(match?.[2]), raw: String(raw) }
  }

  async function counts(): Promise<{ player: number; profile: number; session: number }> {
    const { rows } = await owner.query<{ player: number; profile: number; session: number }>(
      `select (select count(*)::int from player) as player,
              (select count(*)::int from player_profile) as profile,
              (select count(*)::int from player_session) as session`,
    )
    return rows[0] ?? { player: -1, profile: -1, session: -1 }
  }

  async function sessionRow(playerId: string) {
    const { rows } = await owner.query<{
      last_used_at: Date
      expires_at: Date
      revoked_at: Date | null
      transport: string
      client: string
      app_version: string | null
    }>(
      'select last_used_at, expires_at, revoked_at, transport, client, app_version from player_session where player_id = $1',
      [playerId],
    )
    expect(rows).toHaveLength(1)
    return rows[0]
  }

  it('reads never create a player', async () => {
    const app = await make()
    expect((await me(app)).statusCode).toBe(204)
    // A well-formed but unknown token is not a reason to create one either.
    const res = await me(app, 'A'.repeat(43))
    expect(res.statusCode).toBe(204)
    expect(res.headers['set-cookie']).toMatch(/^__Host-t10_sid=; Max-Age=0;/)
    expect((await app.inject({ method: 'GET', url: '/readyz' })).statusCode).toBe(200)
    expect(await counts()).toEqual({ player: 0, profile: 0, session: 0 })
  })

  it('the first write creates exactly one guest, profile and session; later writes reuse it', async () => {
    const app = await make()
    const first = await write(app)
    expect(first.statusCode).toBe(200)
    const { playerId } = first.json<{ playerId: string }>()
    const cookie = sessionCookie(first)
    expect(await counts()).toEqual({ player: 1, profile: 1, session: 1 })

    for (let i = 0; i < 3; i++) {
      const again = await write(app, cookie.value)
      expect(again.json()).toMatchObject({ playerId })
      expect(again.headers['set-cookie']).toBeUndefined()
    }
    expect(await counts()).toEqual({ player: 1, profile: 1, session: 1 })

    const res = await me(app, cookie.value)
    expect(res.statusCode).toBe(200)
    const body = MeResponse.parse(res.json())
    expect(body).toMatchObject({
      playerId,
      kind: 'guest',
      streak: null,
      logins: [],
      profile: { avatarId: 'default' },
    })
    expect(body.profile.username).toMatch(/^[A-Za-z]+\d{2,4}$/)
    expect(body.profile.playerCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/)

    const row = await sessionRow(playerId)
    expect(row).toMatchObject({
      transport: 'cookie',
      client: 'web',
      app_version: null,
      revoked_at: null,
    })
  })

  it('the session cookie is __Host-, HttpOnly, Secure, SameSite=Lax, Path=/, no Domain, 400 days', async () => {
    const cookie = sessionCookie(await write(await make()))
    expect(cookie.raw).toBe(
      `__Host-t10_sid=${cookie.value}; Max-Age=${MAX_AGE_400_DAYS}; ${COOKIE_ATTRS}`,
    )
    expect(cookie.raw).not.toMatch(/domain=/i)
    expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it.each([
    ['cross-site', { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, 403],
    ['no fetch metadata or Origin', { 'content-type': 'application/json' }, 403],
    ['text/plain', { 'content-type': 'text/plain', 'sec-fetch-site': 'same-origin' }, 415],
    [
      'form-encoded',
      { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' },
      415,
    ],
  ])('%s POSTs are rejected and create nothing', async (_name, headers, status) => {
    const res = await write(await make(), undefined, headers)
    expect(res.statusCode).toBe(status)
    expect(res.headers['set-cookie']).toBeUndefined()
    expect(await counts()).toEqual({ player: 0, profile: 0, session: 0 })
  })

  it('the database holds only the HMAC of the token, never the token', async () => {
    const app = await make()
    const { value: token } = sessionCookie(await write(app))
    const expected = createHmac('sha256', PEPPER).update(token).digest()
    const { rows } = await owner.query<{ token_hash: Buffer; row: string }>(
      'select token_hash, row_to_json(s)::text as row from player_session s',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.token_hash.equals(expected)).toBe(true)
    const raw = Buffer.from(token, 'base64url')
    for (const needle of [token, raw.toString('hex'), raw.toString('base64')]) {
      expect(rows[0]?.row).not.toContain(needle)
    }
    const dump = await owner.query<{ t: string }>(
      `select string_agg(x::text, '|') as t from (
         select row_to_json(p)::text as x from player p
         union all select row_to_json(pp)::text from player_profile pp) q`,
    )
    expect(dump.rows[0]?.t).not.toContain(token)
  })

  it('guest creation over the per-IP limit → 429 with Retry-After, and no extra player', async () => {
    const app = await make({ RATE_LIMIT_GUEST_CREATE_PER_HOUR: '2' })
    const [a, b] = [await write(app), await write(app)]
    expect([a.statusCode, b.statusCode]).toEqual([200, 200])
    const limited = await write(app)
    expect(limited.statusCode).toBe(429)
    expect(Problem.parse(limited.json()).type).toBe('rate_limited')
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
    expect(await counts()).toMatchObject({ player: 2 })
    // An existing session is not subject to the guest-creation limit.
    expect((await write(app, sessionCookie(a).value)).statusCode).toBe(200)
    // Nor is another client IP.
    const other = await app.inject({
      method: 'POST',
      url: '/api/v1/__write',
      headers: JSON_SAME_ORIGIN,
      payload: '{}',
      remoteAddress: '10.9.9.9',
    })
    expect(other.statusCode).toBe(200)
  })

  it('expiry slides: re-issued after 24 h of use, never more than 400 days ahead', async () => {
    const app = await make()
    const created = await write(app)
    const { playerId } = created.json<{ playerId: string }>()
    const token = sessionCookie(created).value
    const initial = await sessionRow(playerId)
    expect(initial?.expires_at.getTime()).toBe(T0 + 400 * DAY)

    now = T0 + 23 * HOUR
    const early = await me(app, token)
    expect(early.statusCode).toBe(200)
    expect(early.headers['set-cookie']).toBeUndefined()
    expect((await sessionRow(playerId))?.expires_at.getTime()).toBe(T0 + 400 * DAY)

    now = T0 + 300 * DAY
    const later = await me(app, token)
    expect(later.statusCode).toBe(200)
    const reissued = sessionCookie(later)
    expect(reissued.value).toBe(token)
    expect(reissued.maxAge).toBe(MAX_AGE_400_DAYS)
    const row = await sessionRow(playerId)
    expect(row?.last_used_at.getTime()).toBe(now)
    expect(row?.expires_at.getTime()).toBe(now + 400 * DAY)
    const { rows } = await owner.query<{ last_seen_at: Date }>(
      'select last_seen_at from player where id = $1',
      [playerId],
    )
    expect(rows[0]?.last_seen_at.getTime()).toBe(now)

    // Kept alive past the first 400 days by use.
    now = T0 + 500 * DAY
    expect((await me(app, token)).statusCode).toBe(200)
  })

  it('an expired session behaves as a new guest', async () => {
    const app = await make()
    const created = await write(app)
    const oldPlayer = created.json<{ playerId: string }>().playerId
    const token = sessionCookie(created).value

    now = T0 + 400 * DAY
    const read = await me(app, token)
    expect(read.statusCode).toBe(204)
    expect(read.headers['set-cookie']).toBe(`__Host-t10_sid=; Max-Age=0; ${COOKIE_ATTRS}`)
    expect(await counts()).toMatchObject({ player: 1 })

    const next = await write(app, token)
    expect(next.statusCode).toBe(200)
    expect(next.json<{ playerId: string }>().playerId).not.toBe(oldPlayer)
    const fresh = sessionCookie(next)
    expect(fresh.value).not.toBe(token)
    expect(fresh.maxAge).toBe(MAX_AGE_400_DAYS)
    expect(await counts()).toEqual({ player: 2, profile: 2, session: 2 })
  })

  it('DELETE /api/v1/session revokes the session; the old cookie then reads as no session', async () => {
    const app = await make()
    const created = await write(app)
    const { playerId } = created.json<{ playerId: string }>()
    const token = sessionCookie(created).value

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/session',
      headers: { 'sec-fetch-site': 'same-origin' },
      cookies: { [SESSION_COOKIE]: token },
    })
    expect(res.statusCode).toBe(204)
    expect(res.headers['set-cookie']).toBe(`__Host-t10_sid=; Max-Age=0; ${COOKIE_ATTRS}`)
    expect((await sessionRow(playerId))?.revoked_at?.getTime()).toBe(T0)
    expect((await me(app, token)).statusCode).toBe(204)
    expect(await counts()).toMatchObject({ player: 1 })
  })
})

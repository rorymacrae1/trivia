import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { Problem } from '@t10/contracts'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/platform/config'
import { hostCookie, readCookie } from '../src/platform/cookies'
import { uuidv7 } from '../src/platform/ids'
import { SESSION_COOKIE } from '../src/modules/identity'
import { generateUsername } from '../src/modules/identity/namePolicy'
import {
  generatePlayerCode,
  hashSessionToken,
  isWellFormedToken,
  newSessionToken,
} from '../src/modules/identity/tokens'

const T0 = Date.parse('2026-12-09T10:00:00Z')
const ORIGIN = 'https://top10.example'
const SAME_ORIGIN = { 'sec-fetch-site': 'same-origin' }

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

async function make(env: Record<string, string> = {}): Promise<FastifyInstance> {
  app = await buildApp({
    config: loadConfig({ NODE_ENV: 'test', PUBLIC_ORIGIN: ORIGIN, ...env }),
    clock: { now: () => T0 },
    logger: false,
  })
  app.post('/api/v1/echo', async (request) => ({ ok: true, body: request.body ?? null }))
  app.get('/ip', async (request) => ({ ip: request.ip }))
  app.post('/api/v1/write', async (request, reply) => app?.identity.ensurePlayer(request, reply))
  return app
}

function problemType(res: { statusCode: number; json: () => unknown }): string {
  return Problem.parse(res.json()).type
}

describe('session tokens and cookies', () => {
  it('tokens are 32 random bytes in base64url and hash to 32 bytes', () => {
    const token = newSessionToken()
    expect(isWellFormedToken(token)).toBe(true)
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    expect(newSessionToken()).not.toBe(token)
    const hash = hashSessionToken('pepper'.repeat(6), token)
    expect(hash).toHaveLength(32)
    expect(hashSessionToken('other'.repeat(7), token).equals(hash)).toBe(false)
  })

  it.each(['', 'short', 'a'.repeat(44), `${'a'.repeat(42)}=`, `${'a'.repeat(42)}+`])(
    'rejects malformed token %j',
    (t) => {
      expect(isWellFormedToken(t)).toBe(false)
    },
  )

  it('generated usernames and player codes satisfy the table constraints', () => {
    for (let i = 0; i < 500; i++) {
      const username = generateUsername()
      expect(username.length).toBeGreaterThanOrEqual(3)
      expect(username.length).toBeLessThanOrEqual(20)
      expect(username).toMatch(/^[A-Za-z]+\d{2,4}$/)
      expect(generatePlayerCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/)
    }
  })

  it('uuidv7 encodes the clock time and version 7', () => {
    const id = uuidv7(T0)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(parseInt(id.replaceAll('-', '').slice(0, 12), 16)).toBe(T0)
  })

  it('hostCookie sets the __Host- attributes and no Domain', () => {
    const cookie = hostCookie(SESSION_COOKIE, 'abc', { maxAgeSeconds: 10 })
    expect(cookie).toBe('__Host-t10_sid=abc; Max-Age=10; Path=/; HttpOnly; Secure; SameSite=Lax')
    expect(cookie).not.toMatch(/domain/i)
  })

  it('readCookie finds the named cookie only', () => {
    expect(readCookie('a=1; __Host-t10_sid=tok; b=2', SESSION_COOKIE)).toBe('tok')
    expect(readCookie('x__Host-t10_sid=tok', SESSION_COOKIE)).toBeUndefined()
    expect(readCookie(undefined, SESSION_COOKIE)).toBeUndefined()
  })
})

describe('CSRF guard (ADR-0009 §3)', () => {
  const post = (a: FastifyInstance, headers: Record<string, string>, payload = '{"a":1}') =>
    a.inject({ method: 'POST', url: '/api/v1/echo', headers, payload })

  it('accepts same-origin JSON (Sec-Fetch-Site)', async () => {
    const res = await post(await make(), { 'content-type': 'application/json', ...SAME_ORIGIN })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ok: true, body: { a: 1 } })
  })

  it('accepts JSON with Origin = PUBLIC_ORIGIN when Sec-Fetch-Site is absent', async () => {
    const res = await post(await make(), {
      'content-type': 'application/json; charset=utf-8',
      origin: ORIGIN,
    })
    expect(res.statusCode).toBe(200)
  })

  it.each([
    ['cross-site', { 'sec-fetch-site': 'cross-site', origin: ORIGIN }],
    ['same-site', { 'sec-fetch-site': 'same-site' }],
    ['foreign Origin', { origin: 'https://evil.example' }],
    ['neither header', {}],
  ])('rejects %s JSON POSTs with 403', async (_name, headers) => {
    const res = await post(await make(), { 'content-type': 'application/json', ...headers })
    expect(res.statusCode).toBe(403)
    expect(problemType(res)).toBe('cross_site_request')
  })

  it.each(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x'])(
    'rejects %s POSTs with 415, even same-origin',
    async (contentType) => {
      const res = await post(await make(), { 'content-type': contentType, ...SAME_ORIGIN }, 'a=1')
      expect(res.statusCode).toBe(415)
      expect(problemType(res)).toBe('unsupported_media_type')
    },
  )

  it('rejects a POST without Content-Type', async () => {
    const res = await (
      await make()
    ).inject({ method: 'POST', url: '/api/v1/echo', headers: SAME_ORIGIN })
    expect(res.statusCode).toBe(415)
  })

  it('without PUBLIC_ORIGIN, an Origin-only request is refused', async () => {
    app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), logger: false })
    app.post('/api/v1/echo', async () => ({ ok: true }))
    const res = await post(app, {
      'content-type': 'application/json',
      origin: 'http://localhost:5317',
    })
    expect(res.statusCode).toBe(403)
  })

  it('bodiless DELETE /api/v1/session needs same origin, not a Content-Type', async () => {
    const a = await make()
    const cross = await a.inject({
      method: 'DELETE',
      url: '/api/v1/session',
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    expect(cross.statusCode).toBe(403)
    const ok = await a.inject({ method: 'DELETE', url: '/api/v1/session', headers: SAME_ORIGIN })
    expect(ok.statusCode).toBe(204)
    expect(ok.headers['set-cookie']).toBe(
      `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
    )
  })

  it('safe methods are not checked', async () => {
    const res = await (
      await make()
    ).inject({ method: 'GET', url: '/api/v1/me', headers: { 'sec-fetch-site': 'cross-site' } })
    expect(res.statusCode).toBe(204)
  })
})

describe('GET /api/v1/me without a database session', () => {
  it('204, no-store, no cookie set when there is no session cookie', async () => {
    const res = await (await make()).inject({ method: 'GET', url: '/api/v1/me' })
    expect(res.statusCode).toBe(204)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('a malformed session cookie is cleared without a database lookup', async () => {
    const res = await (
      await make()
    ).inject({ method: 'GET', url: '/api/v1/me', cookies: { [SESSION_COOKIE]: 'nope' } })
    expect(res.statusCode).toBe(204)
    expect(res.headers['set-cookie']).toMatch(/^__Host-t10_sid=; Max-Age=0;/)
  })
})

describe('rate limits (ADR-0009 §4)', () => {
  it('default limit per IP → 429 problem with Retry-After; health checks exempt', async () => {
    const a = await make({ RATE_LIMIT_DEFAULT_PER_MINUTE: '2' })
    for (let i = 0; i < 2; i++)
      expect((await a.inject({ method: 'GET', url: '/api/v1/me' })).statusCode).toBe(204)
    const res = await a.inject({ method: 'GET', url: '/api/v1/me' })
    expect(res.statusCode).toBe(429)
    expect(problemType(res)).toBe('rate_limited')
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
    expect((await a.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200)
    expect((await a.inject({ method: 'GET', url: '/readyz' })).statusCode).toBe(200)
    // Another client IP has its own budget.
    expect(
      (await a.inject({ method: 'GET', url: '/api/v1/me', remoteAddress: '10.0.0.2' })).statusCode,
    ).toBe(204)
  })

  it('guest creation limit per IP → 429 with Retry-After before touching the database', async () => {
    const a = await make({ RATE_LIMIT_GUEST_CREATE_PER_HOUR: '1' })
    const write = () =>
      a.inject({
        method: 'POST',
        url: '/api/v1/write',
        headers: { 'content-type': 'application/json', ...SAME_ORIGIN },
        payload: '{}',
      })
    // No database here: the first attempt passes the limit and fails as unavailable.
    expect((await write()).statusCode).toBe(503)
    const res = await write()
    expect(res.statusCode).toBe(429)
    expect(problemType(res)).toBe('rate_limited')
    const retryAfter = Number(res.headers['retry-after'])
    expect(retryAfter).toBeGreaterThan(0)
    expect(retryAfter).toBeLessThanOrEqual(3600)
  })
})

describe('proxy trust as a hop count', () => {
  const ip = async (a: FastifyInstance, xff?: string) =>
    (
      await a.inject({
        method: 'GET',
        url: '/ip',
        remoteAddress: '10.0.0.1',
        headers: xff ? { 'x-forwarded-for': xff } : {},
      })
    ).json()

  it('TRUST_PROXY=0 ignores X-Forwarded-For', async () => {
    expect(await ip(await make(), '1.1.1.1')).toEqual({ ip: '10.0.0.1' })
  })

  it('TRUST_PROXY=1 takes the address the one trusted proxy saw, not a client-spoofed one', async () => {
    expect(await ip(await make({ TRUST_PROXY: '1' }), '6.6.6.6, 2.2.2.2')).toEqual({
      ip: '2.2.2.2',
    })
  })

  // Staging's chain (render.yaml): Vercel sets the player's address, then Cloudflare and Render each append one.
  it('TRUST_PROXY=4 reaches the player through Vercel, Cloudflare and Render', async () => {
    const chain = '6.6.6.6, 3.3.3.3, 172.71.0.1, 10.30.0.1'
    expect(await ip(await make({ TRUST_PROXY: '4' }), chain)).toEqual({ ip: '6.6.6.6' })
  })

  it('TRUST_PROXY=2 walks two hops', async () => {
    expect(await ip(await make({ TRUST_PROXY: '2' }), '6.6.6.6, 3.3.3.3, 2.2.2.2')).toEqual({
      ip: '3.3.3.3',
    })
  })
})

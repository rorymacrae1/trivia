import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { BOT_CHECK_HEADER, Problem } from '@t10/contracts'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/platform/config'
import { ORIGIN_HEADER } from '../src/platform/originGuard'
import { silentReporter } from '../src/platform/reporter'

const SECRET = 'an-origin-secret-of-32-characters'
const KEYS = { TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'secret-key' }

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

/** What Cloudflare answers next: a body, a bare status, or no answer. */
type Verdict = object | number | 'down'

async function make(env: Record<string, string>, verdict: Verdict = { success: true }) {
  const sent: { url: string; body: unknown }[] = []
  const alerts: string[] = []
  const lines: string[] = []
  app = await buildApp({
    config: loadConfig({
      NODE_ENV: 'test',
      PUBLIC_ORIGIN: 'https://top10.example',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      BREVO_API_KEY: 'key',
      EMAIL_FROM: 'play@example.com',
      ...env,
    }),
    logStream: { write: (line: string) => void lines.push(line) },
    reporter: { ...silentReporter, alert: (key) => void alerts.push(key) },
    signInFetch: async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) })
      if (verdict === 'down') throw new TypeError('fetch failed')
      return typeof verdict === 'number'
        ? new Response('oops', { status: verdict })
        : new Response(JSON.stringify(verdict))
    },
  })
  // Stands for anything that needs a player: with no database, one that gets as far as creating a guest is a 503.
  app.post('/api/v1/write', async (request, reply) => app?.identity.ensurePlayer(request, reply))
  const post = async (url: string, token?: string, payload: object = {}) => {
    const res = await (app as FastifyInstance).inject({
      method: 'POST',
      url: `/api/v1${url}`,
      headers: {
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        ...(token !== undefined && { [BOT_CHECK_HEADER]: token }),
      },
      payload: JSON.stringify(payload),
    })
    return { status: res.statusCode, problem: Problem.safeParse(res.json()).data }
  }
  return { app, sent, alerts, lines, post }
}

describe('only the site can call the API (ADR-0024 §1)', () => {
  const get = (a: FastifyInstance, url: string, secret?: string) =>
    a.inject({
      method: 'GET',
      url,
      headers: secret === undefined ? {} : { [ORIGIN_HEADER]: secret },
    })

  it('refuses a request without the secret, or with another, and answers the site', async () => {
    const { app } = await make({ ORIGIN_SECRET: SECRET })
    for (const wrong of [undefined, '', '$ORIGIN_SECRET', `${SECRET}x`]) {
      const res = await get(app, '/api/v1/me', wrong)
      expect(res.statusCode).toBe(403)
      expect(Problem.parse(res.json()).type).toBe('direct_access')
    }
    expect((await get(app, '/api/v1/me', SECRET)).statusCode).toBe(204)
  })

  it('leaves the health checks open and unknown addresses closed', async () => {
    const { app } = await make({ ORIGIN_SECRET: SECRET })
    expect((await get(app, '/healthz')).statusCode).toBe(200)
    expect((await get(app, '/readyz')).statusCode).toBe(200)
    expect((await get(app, '/api/v1/nope')).statusCode).toBe(403)
  })

  it('refused requests cost the site nothing: they are turned away before the rate limit', async () => {
    const { app } = await make({ ORIGIN_SECRET: SECRET, RATE_LIMIT_DEFAULT_PER_MINUTE: '1' })
    for (let i = 0; i < 3; i++) expect((await get(app, '/api/v1/me')).statusCode).toBe(403)
    expect((await get(app, '/api/v1/me', SECRET)).statusCode).toBe(204)
    expect((await get(app, '/api/v1/me', SECRET)).statusCode).toBe(429)
  })

  it('is off without a secret, and a short one stops the boot', async () => {
    const { app } = await make({})
    expect((await get(app, '/api/v1/me')).statusCode).toBe(204)
    expect(() => loadConfig({ NODE_ENV: 'test', ORIGIN_SECRET: 'short' })).toThrow(/ORIGIN_SECRET/)
  })

  it('never logs the secret', async () => {
    const { app, lines } = await make({ ORIGIN_SECRET: SECRET })
    app.log.info({ req: { headers: { [ORIGIN_HEADER]: SECRET } } }, 'a request')
    expect(lines.join('')).toContain('a request')
    expect(lines.join('')).not.toContain(SECRET)
  })
})

describe('the bot check (ADR-0024 §2)', () => {
  it('asks before a guest is created, with the public key, and lets a passed check through', async () => {
    const { post, sent } = await make(KEYS)
    const first = await post('/write')
    expect(first).toMatchObject({
      status: 403,
      problem: { type: 'bot_check_required', siteKey: 'site-key' },
    })
    expect(sent).toEqual([])
    expect((await post('/write', 'token')).status).toBe(503)
    expect(sent).toEqual([
      {
        url: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        body: { secret: 'secret-key', response: 'token' },
      },
    ])
  })

  it('gives its public key before it is needed, so the browser can run it early (ADR-0053)', async () => {
    const key = async (env: Record<string, string>) => {
      const { app } = await make(env)
      const headers = { host: 'tengle.app' }
      return (await app.inject({ url: '/api/v1/features', headers })).json().botCheckKey
    }
    expect(await key(KEYS)).toBe('site-key')
    expect(await key({})).toBeNull()
  })

  it.each([
    ['google', '/auth/google/start', { returnTo: 'home' }, 200],
    ['email', '/auth/email/start', { email: 'a@example.com' }, 503],
  ])('asks before sign-in with %s', async (_name, url, body, passed) => {
    const { post } = await make(KEYS)
    expect((await post(url, undefined, body)).problem?.type).toBe('bot_check_required')
    expect((await post(url, 'token', body)).status).toBe(passed)
  })

  it.each(['invalid-input-response', 'timeout-or-duplicate'])(
    'refuses a token: %s',
    async (code) => {
      const { post, alerts } = await make(KEYS, { success: false, 'error-codes': [code] })
      expect((await post('/write', 'token')).problem?.type).toBe('bot_check_required')
      expect(alerts).toEqual([])
    },
  )

  it('refuses an oversized token without asking Cloudflare', async () => {
    const { post, sent } = await make(KEYS)
    expect((await post('/write', 'x'.repeat(2049))).status).toBe(403)
    expect(sent).toEqual([])
  })

  it.each<[string, Verdict]>([
    ['is down', 'down'],
    ['answers with an error page', 502],
    ['refuses our secret key', { success: false, 'error-codes': ['invalid-input-secret'] }],
    ['has a problem of its own', { success: false, 'error-codes': ['internal-error'] }],
  ])('lets players in and tells us when Cloudflare %s', async (_name, verdict) => {
    const { post, alerts } = await make(KEYS, verdict)
    expect((await post('/write', 'token')).status).toBe(503)
    expect(alerts).toEqual(['bot-check'])
  })

  it('the first try without a token uses up none of the hourly limit; tries with one do', async () => {
    const { post } = await make({ ...KEYS, RATE_LIMIT_GUEST_CREATE_PER_HOUR: '1' })
    for (let i = 0; i < 3; i++) expect((await post('/write')).status).toBe(403)
    expect((await post('/write', 'token')).status).toBe(503)
    expect((await post('/write', 'token')).status).toBe(429)
  })

  it('is off without keys, and one key alone stops the boot', async () => {
    const { post } = await make({})
    expect((await post('/write')).status).toBe(503)
    expect(() => loadConfig({ NODE_ENV: 'test', TURNSTILE_SITE_KEY: 'k' })).toThrow(/TURNSTILE/)
  })
})

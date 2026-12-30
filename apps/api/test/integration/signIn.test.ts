import { generateKeyPairSync, randomUUID, verify } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { MeResponse, type SignInMethod } from '@t10/contracts'
import { buildApp } from '../../src/app'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { EMAIL_COOKIE, SIGN_IN_COOKIE } from '../../src/modules/identity/signInRoutes'
import { loadConfig } from '../../src/platform/config'

const templateUrl = inject('databaseUrl')

const T0 = Date.parse('2026-12-22T10:00:00Z')
const HOUR = 3_600_000
const ORIGIN = 'https://trivia.example'
const SERVICES_ID = 'example.trivia.web'
const ADA = 'ada@example.com'
/** Who answers at each token endpoint, and for which client. */
const PROVIDER: Record<string, [iss: string, aud: string]> = {
  'https://appleid.apple.com/auth/token': ['https://appleid.apple.com', SERVICES_ID],
  'https://graph.facebook.com/v26.0/oauth/access_token': ['https://www.facebook.com', '1234567890'],
}
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })

/** Google sign-in on its own is covered in leagues.test.ts; this covers Facebook, Apple, email and adding a login. */
describe.skipIf(templateUrl === null)('more ways to sign in (ADR-0022, as t10_app)', () => {
  let dbName: string
  let role: string
  let owner: pg.Client
  let appUrl: string
  let now = T0
  /** What the fake provider answers with. */
  let subject = ''
  let nonce = ''
  let tokenRequests: URLSearchParams[] = []
  let sent: { to: string; subject: string; textContent: string; sender: string; key: string }[] = []
  let vendorStatus = 201
  let logs = ''
  const apps: FastifyInstance[] = []

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u
  }

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `signin_${suffix}`
    role = `t10_app_si_${suffix.slice(0, 12)}`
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
    url.username = role
    url.password = 'it-only'
    appUrl = url.toString()
  })

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()))
    await owner.query('truncate player, email_code, job, job_schedule cascade')
    now = T0
    tokenRequests = []
    sent = []
    vendorStatus = 201
    logs = ''
  })

  afterAll(async () => {
    await owner.end()
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(`drop database ${dbName} with (force)`)
    await admin.query(`drop role ${role}`)
    await admin.end()
  })

  const outside = (async (url, init) => {
    if (String(url) === 'https://api.brevo.com/v3/smtp/email') {
      const body = JSON.parse(String(init?.body))
      sent.push({
        to: body.to[0].email,
        subject: body.subject,
        textContent: body.textContent,
        sender: body.sender.email,
        key: new Headers(init?.headers).get('api-key') ?? '',
      })
      return new Response('{}', { status: vendorStatus })
    }
    tokenRequests.push(new URLSearchParams(String(init?.body)))
    const [iss, aud] = PROVIDER[String(url)] ?? ['https://accounts.google.com', 'google-client']
    const payload = {
      iss,
      aud,
      sub: subject,
      exp: Math.floor(now / 1000) + 3600,
      nonce,
    }
    const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
    return new Response(JSON.stringify({ id_token: `${part({})}.${part(payload)}.sig` }))
  }) as typeof fetch

  async function make(env: Record<string, string | undefined> = {}): Promise<FastifyInstance> {
    const app = await buildApp({
      config: loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'info',
        DATABASE_URL: appUrl,
        PUBLIC_ORIGIN: ORIGIN,
        GOOGLE_CLIENT_ID: 'google-client',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        FACEBOOK_APP_ID: '1234567890',
        FACEBOOK_APP_SECRET: 'facebook-secret',
        APPLE_SERVICES_ID: SERVICES_ID,
        APPLE_TEAM_ID: 'TEAM123456',
        APPLE_KEY_ID: 'KEY1234567',
        APPLE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        BREVO_API_KEY: 'brevo-key',
        EMAIL_FROM: 'play@trivia.example',
        ROUND_SWEEP_INTERVAL_MS: '0',
        JOB_POLL_INTERVAL_MS: '0',
        RATE_LIMIT_GUEST_CREATE_PER_HOUR: '1000',
        RATE_LIMIT_SIGN_IN_PER_HOUR: '1000',
        ...env,
      }),
      clock: { now: () => now },
      logStream: { write: (line) => void (logs += line) },
      signInFetch: outside,
    })
    apps.push(app)
    return app
  }

  type Jar = Record<string, string>
  /** One browser: keeps the cookies it is given. */
  function browser(app: FastifyInstance) {
    const jar: Jar = {}
    const send = async (
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
      url: string,
      body?: unknown,
    ) => {
      const res = await app.inject({
        method,
        url,
        cookies: { ...jar },
        headers: method === 'GET' ? { 'sec-fetch-site': 'cross-site' } : JSON_SAME_ORIGIN,
        ...(body !== undefined && { payload: JSON.stringify(body) }),
      })
      for (const c of [res.headers['set-cookie'] ?? []].flat()) {
        const [pair = '', maxAge] = c.split('; ')
        const eq = pair.indexOf('=')
        if (maxAge === 'Max-Age=0') delete jar[pair.slice(0, eq)]
        else jar[pair.slice(0, eq)] = pair.slice(eq + 1)
      }
      return res
    }
    const me = async () => MeResponse.parse((await send('GET', '/api/v1/me')).json())
    const guest = async () =>
      MeResponse.parse((await send('PATCH', '/api/v1/me/profile', { avatarId: 'default' })).json())
        .playerId
    /** Leaves for the provider and comes back as `as`. Returns the address at the provider and the page after. */
    async function provider(name: 'google' | 'facebook' | 'apple', as: string, link = false) {
      const started = await send('POST', `/api/v1/auth/${name}/start`, { returnTo: 'stats', link })
      expect(started.statusCode).toBe(200)
      const url = new URL(started.json().url)
      subject = as
      nonce = url.searchParams.get('nonce') ?? ''
      const state = url.searchParams.get('state')
      const res = await send('GET', `/api/v1/auth/${name}/callback?code=abc&state=${state}`)
      expect(res.statusCode).toBe(303)
      return { url, location: res.headers.location }
    }
    const ask = (email = ADA) => send('POST', '/api/v1/auth/email/start', { email })
    const enter = (code: string, link = false) =>
      send('POST', '/api/v1/auth/email/verify', { code, returnTo: 'daily', link })
    async function email(address = ADA, link = false): Promise<string> {
      expect((await ask(address)).statusCode).toBe(200)
      const res = await enter(lastCode(), link)
      expect(res.statusCode).toBe(200)
      return res.json().location
    }
    return { jar, send, me, guest, provider, ask, enter, email }
  }

  const lastCode = () => /\b\d{6}\b/.exec(sent.at(-1)?.textContent ?? '')?.[0] ?? ''
  const wrongCode = () => String((Number(lastCode()) + 1) % 1_000_000).padStart(6, '0')
  const count = async (table: string) =>
    (await owner.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n
  const type = (res: { json: () => { type?: string } }) => res.json().type

  it('lists what is configured, in the order to offer it', async () => {
    const features = async (env?: Record<string, undefined>) =>
      (await (await make(env)).inject('/api/v1/features')).json().signIn as SignInMethod[]
    expect(await features()).toEqual(['google', 'facebook', 'apple', 'email'])
    const noApple = {
      FACEBOOK_APP_ID: undefined,
      FACEBOOK_APP_SECRET: undefined,
      APPLE_SERVICES_ID: undefined,
      APPLE_TEAM_ID: undefined,
      APPLE_KEY_ID: undefined,
      APPLE_PRIVATE_KEY: undefined,
    }
    expect(
      await features({ ...noApple, GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined }),
    ).toEqual(['email'])
    const b = browser(await make({ ...noApple, BREVO_API_KEY: undefined, EMAIL_FROM: undefined }))
    for (const res of [
      await b.send('POST', '/api/v1/auth/facebook/start', { returnTo: 'home' }),
      await b.send('POST', '/api/v1/auth/apple/start', { returnTo: 'home' }),
      await b.ask(),
      await b.enter('123456'),
    ])
      expect([res.statusCode, type(res)]).toEqual([404, 'sign_in_off'])
  })

  describe('Facebook (ADR-0042)', () => {
    it('asks only who the player is, and keeps only the id', async () => {
      const b = browser(await make())
      const { url, location } = await b.provider('facebook', 'fb-1')
      expect(url.origin + url.pathname).toBe('https://www.facebook.com/v26.0/dialog/oauth')
      expect(Object.fromEntries(url.searchParams)).toEqual({
        client_id: '1234567890',
        redirect_uri: `${ORIGIN}/api/v1/auth/facebook/callback`,
        response_type: 'code',
        scope: 'openid',
        state: expect.stringMatching(/^[\w-]{43}$/),
        nonce: expect.stringMatching(/^[\w-]{43}$/),
        code_challenge: expect.stringMatching(/^[\w-]{43}$/),
        code_challenge_method: 'S256',
      })
      expect(tokenRequests[0]?.get('client_secret')).toBe('facebook-secret')
      expect(tokenRequests[0]?.get('code_verifier')).toMatch(/^[\w-]{43}$/)
      expect(location).toBe('/stats?signin=linked')
      expect((await b.me()).logins).toEqual(['facebook'])
      const { rows } = await owner.query('select provider, provider_subject from account')
      expect(rows).toEqual([{ provider: 'facebook', provider_subject: 'fb-1' }])
    })

    it('reports Facebook’s cancel', async () => {
      const b = browser(await make())
      const started = await b.send('POST', '/api/v1/auth/facebook/start', { returnTo: 'league' })
      const state = new URL(started.json().url).searchParams.get('state')
      const cancelled = await b.send(
        'GET',
        `/api/v1/auth/facebook/callback?error_reason=user_denied&error=access_denied&error_description=Permissions+error.&state=${state}`,
      )
      expect(cancelled.headers.location).toBe('/league?signin=cancelled')
    })
  })

  describe('Apple (§2)', () => {
    it('asks for no personal data and signs its own client secret', async () => {
      const b = browser(await make())
      const { url, location } = await b.provider('apple', 'apple-1')
      expect(url.origin + url.pathname).toBe('https://appleid.apple.com/auth/authorize')
      expect(Object.fromEntries(url.searchParams)).toEqual({
        client_id: SERVICES_ID,
        redirect_uri: `${ORIGIN}/api/v1/auth/apple/callback`,
        response_type: 'code',
        response_mode: 'query',
        state: expect.stringMatching(/^[\w-]{43}$/),
        nonce: expect.stringMatching(/^[\w-]{43}$/),
      })
      expect(location).toBe('/stats?signin=linked')
      expect((await b.me()).logins).toEqual(['apple'])

      const [header = '', payload = '', signature = ''] = (
        tokenRequests[0]?.get('client_secret') ?? ''
      ).split('.')
      const read = (v: string) => JSON.parse(Buffer.from(v, 'base64url').toString())
      expect(read(header)).toEqual({ alg: 'ES256', kid: 'KEY1234567' })
      expect(read(payload)).toEqual({
        iss: 'TEAM123456',
        iat: T0 / 1000,
        exp: T0 / 1000 + 300,
        aud: 'https://appleid.apple.com',
        sub: SERVICES_ID,
      })
      expect(
        verify(
          'sha256',
          Buffer.from(`${header}.${payload}`),
          { key: publicKey, dsaEncoding: 'ieee-p1363' },
          Buffer.from(signature, 'base64url'),
        ),
      ).toBe(true)
    })

    it('reports Apple’s cancel, and refuses an attempt that began at Google', async () => {
      const b = browser(await make())
      const start = async (name: string) =>
        new URL(
          (await b.send('POST', `/api/v1/auth/${name}/start`, { returnTo: 'league' })).json().url,
        ).searchParams.get('state')
      const cancelled = await b.send(
        'GET',
        `/api/v1/auth/apple/callback?error=user_cancelled_authorize&state=${await start('apple')}`,
      )
      expect(cancelled.headers.location).toBe('/league?signin=cancelled')
      const mixed = await b.send(
        'GET',
        `/api/v1/auth/apple/callback?code=abc&state=${await start('google')}`,
      )
      expect(mixed.headers.location).toBe('/league?signin=failed')
      expect(tokenRequests).toHaveLength(0)
      expect(b.jar[SIGN_IN_COOKIE]).toBeUndefined()
    })
  })

  describe('email code (§3)', () => {
    it('registers the current guest; the same address elsewhere, in any case, is the same player', async () => {
      const app = await make()
      const a = browser(app)
      const playerId = await a.guest()
      expect(await a.email(' Ada@Example.com ')).toBe('/daily?signin=linked')
      expect(await a.me()).toMatchObject({ playerId, kind: 'registered', logins: ['email'] })
      expect(sent).toMatchObject([
        {
          to: ADA,
          sender: 'play@trivia.example',
          key: 'brevo-key',
          subject: expect.stringContaining(lastCode()),
        },
      ])
      expect(a.jar[EMAIL_COOKIE]).toBeUndefined()
      const b = browser(app)
      expect(await b.email(ADA)).toBe('/daily?signin=existing')
      expect((await b.me()).playerId).toBe(playerId)
    })

    it('works once, only for ten minutes, and only in the browser that asked', async () => {
      const app = await make()
      const [a, thief] = [browser(app), browser(app)]
      await a.ask()
      const code = lastCode()
      expect(type(await thief.enter(code))).toBe('code_expired')
      const token = a.jar[EMAIL_COOKIE] ?? ''
      expect((await a.enter(code)).statusCode).toBe(200)
      a.jar[EMAIL_COOKIE] = token
      expect(type(await a.enter(code))).toBe('code_expired')
      await a.ask()
      now += 10 * 60_000
      expect(type(await a.enter(lastCode()))).toBe('code_expired')
      expect(await count('account')).toBe(1)
    })

    it('stops after five wrong tries, even with the right code, even at once', async () => {
      const b = browser(await make())
      await b.ask()
      const answers = await Promise.all(Array.from({ length: 8 }, () => b.enter(wrongCode())))
      const types = answers.map(type)
      expect(types.filter((t) => t === 'code_wrong')).toHaveLength(4)
      expect(types.filter((t) => t === 'code_expired')).toHaveLength(4)
      expect(type(await b.enter(lastCode()))).toBe('code_expired')
      expect(await count('player')).toBe(0)
    })

    it('one code used twice at the same moment signs in once', async () => {
      const b = browser(await make())
      await b.ask()
      const both = await Promise.all([b.enter(lastCode()), b.enter(lastCode())])
      expect(both.map((r) => r.statusCode).sort()).toEqual([200, 400])
    })

    it('sends one address at most 5 codes an hour and 10 a day, from anywhere, even at once', async () => {
      const app = await make()
      const ask = async (n: number) =>
        (await Promise.all(Array.from({ length: n }, () => browser(app).ask()))).filter(
          (r) => r.statusCode === 200,
        ).length
      expect(await ask(8)).toBe(5)
      const refused = await browser(app).ask()
      expect([refused.statusCode, refused.headers['retry-after']]).toEqual([429, '3600'])
      expect((await browser(app).ask('bob@example.com')).statusCode).toBe(200)
      now += HOUR
      expect(await ask(8)).toBe(5)
      now += HOUR
      expect(await ask(1)).toBe(0)
      now += 23 * HOUR
      expect(await ask(1)).toBe(1)
    })

    it.each([
      '',
      'ada',
      'ada@',
      'a b@example.com',
      `${'a'.repeat(250)}@example.com`,
      'a@b.com\nbcc:x@y.com',
    ])('refuses "%s" without sending', async (address) => {
      expect((await browser(await make()).ask(address)).statusCode).toBe(400)
      expect(sent).toHaveLength(0)
    })

    it('says when the email could not be sent, sets no cookie, and keeps address and code out of the logs', async () => {
      const b = browser(await make())
      vendorStatus = 401
      const res = await b.ask()
      expect([res.statusCode, type(res)]).toEqual([503, 'email_not_sent'])
      expect(b.jar[EMAIL_COOKIE]).toBeUndefined()
      vendorStatus = 201
      await b.email()
      expect(logs).toContain('sign-in email not sent')
      expect(logs).not.toContain(ADA)
      expect(logs).not.toContain(lastCode())
    })

    it('stores no code, and the hourly job deletes the address after a day', async () => {
      const app = await make()
      await browser(app).ask()
      const row = JSON.stringify((await owner.query('select * from email_code')).rows)
      expect(row).not.toContain(lastCode())
      const run = async () => {
        await app.jobs.schedulePeriodic()
        while ((await app.jobs.runDue()).claimed > 0);
      }
      now += 23 * HOUR
      await run()
      expect(await count('email_code')).toBe(1)
      now += HOUR
      await run()
      expect(await count('email_code')).toBe(0)
    })

    it('deleting the player deletes the address everywhere, and nobody else’s', async () => {
      const app = await make()
      const [a, b] = [browser(app), browser(app)]
      await a.email()
      await b.email('bob@example.com')
      expect((await a.send('DELETE', '/api/v1/me')).statusCode).toBe(204)
      expect((await owner.query('select email from email_code')).rows).toEqual([
        { email: 'bob@example.com' },
      ])
      expect((await owner.query('select provider_subject as s from account')).rows).toEqual([
        { s: 'bob@example.com' },
      ])
    })
  })

  describe('adding a login (§4)', () => {
    it('any added login opens the same player, and the session stays', async () => {
      const app = await make()
      const a = browser(app)
      await a.provider('google', 'google-1')
      const { playerId } = await a.me()
      const session = a.jar[SESSION_COOKIE]
      expect((await a.provider('apple', 'apple-1', true)).location).toBe('/stats?signin=added')
      expect(await a.email(ADA, true)).toBe('/daily?signin=added')
      expect(await a.me()).toMatchObject({ playerId, logins: ['google', 'apple', 'email'] })
      expect(a.jar[SESSION_COOKIE]).toBe(session)
      expect((await a.provider('apple', 'apple-1', true)).location).toBe('/stats?signin=added')
      const b = browser(app)
      expect(await b.email()).toBe('/daily?signin=existing')
      expect((await b.me()).playerId).toBe(playerId)
      expect(await count('account')).toBe(3)
    })

    it('a login that opens another player is refused and changes nothing', async () => {
      const app = await make()
      const [a, b] = [browser(app), browser(app)]
      await a.email()
      await b.provider('google', 'google-1')
      const before = await b.me()
      expect(await b.email(ADA, true)).toBe('/daily?signin=taken')
      expect(await b.me()).toEqual(before)
    })

    it('a second email is refused with a result, and its code is not spent', async () => {
      const b = browser(await make())
      await b.email(ADA)
      const before = await b.me()
      await b.ask('grace@example.com')
      const code = lastCode()
      expect(await b.enter(code, true).then((r) => r.json().location)).toBe('/daily?signin=already')
      expect(await b.me()).toEqual(before)
      // Only the first sign-in's code was spent.
      expect(await count(`email_code where used_at is not null`)).toBe(1)
    })

    it('needs a signed-in player, and the same one at the end', async () => {
      const app = await make()
      const b = browser(app)
      const link = { returnTo: 'stats', link: true }
      expect((await b.send('POST', '/api/v1/auth/apple/start', link)).statusCode).toBe(401)
      await b.guest()
      expect((await b.send('POST', '/api/v1/auth/apple/start', link)).statusCode).toBe(401)
      await b.ask()
      expect((await b.enter(lastCode(), true)).statusCode).toBe(401)

      await b.provider('google', 'google-1')
      const started = await b.send('POST', '/api/v1/auth/apple/start', link)
      const url = new URL(started.json().url)
      const attempt = b.jar[SIGN_IN_COOKIE] ?? ''
      await b.provider('google', 'google-2')
      b.jar[SIGN_IN_COOKIE] = attempt
      subject = 'apple-1'
      nonce = url.searchParams.get('nonce') ?? ''
      const back = await b.send(
        'GET',
        `/api/v1/auth/apple/callback?code=abc&state=${url.searchParams.get('state')}`,
      )
      expect(back.headers.location).toBe('/stats?signin=failed')
      expect(await count(`account where provider = 'apple'`)).toBe(0)
    })

    it('a second Google account is refused, not swapped in', async () => {
      const b = browser(await make())
      await b.provider('google', 'google-1')
      expect((await b.provider('google', 'google-2', true)).location).toBe('/stats?signin=already')
      expect((await b.me()).logins).toEqual(['google'])
    })
  })
})

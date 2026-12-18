import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { HealthResponse, Problem, TestClockResponse } from '@t10/contracts'
import { buildApp } from '../src/app'
import { loadConfig, type Config } from '../src/platform/config'
import { PROBLEM_CONTENT_TYPE, ProblemError } from '../src/platform/problem'
import { TEST_CLOCK_PATH } from '../src/platform/testClock'

const T0 = Date.parse('2026-12-09T10:00:00Z')
const fixedClock = { now: () => T0 }

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

async function make(env: Record<string, string> = {}, config?: Config): Promise<FastifyInstance> {
  app = await buildApp({
    config: config ?? loadConfig({ NODE_ENV: 'test', ...env }),
    clock: fixedClock,
    logger: false,
  })
  return app
}

function expectProblem(
  res: { statusCode: number; headers: Record<string, unknown>; json: () => unknown },
  status: number,
  type: string,
): Problem {
  expect(res.statusCode).toBe(status)
  expect(res.headers['content-type']).toBe(PROBLEM_CONTENT_TYPE)
  const body = Problem.parse(res.json())
  expect(body).toMatchObject({ status, type })
  return body
}

describe('health', () => {
  it('GET /healthz returns ok', async () => {
    const res = await (await make()).inject({ method: 'GET', url: '/healthz' })
    expect(res.statusCode).toBe(200)
    expect(HealthResponse.parse(res.json())).toEqual({ status: 'ok' })
  })

  it('GET /readyz without a database → ready, status only', async () => {
    const res = await (await make()).inject({ method: 'GET', url: '/readyz' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ready' })
  })

  it('GET /readyz → 503 not_ready when the database is unreachable', async () => {
    // Port 1 on loopback refuses immediately; no credentials or host details reach the response.
    const res = await (
      await make({ DATABASE_URL: 'postgres://t10:secret@127.0.0.1:1/t10' })
    ).inject({
      method: 'GET',
      url: '/readyz',
    })
    expect(res.statusCode).toBe(503)
    expect(res.json()).toEqual({ status: 'not_ready' })
    expect(res.body).not.toContain('secret')
  })

  it('sets a unique x-request-id on every response', async () => {
    const a = await make()
    const [r1, r2] = await Promise.all([
      a.inject({ method: 'GET', url: '/healthz' }),
      a.inject({ method: 'GET', url: '/nope' }),
    ])
    expect(r1.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
    expect(r2.headers['x-request-id']).not.toBe(r1.headers['x-request-id'])
  })
})

describe('problem+json errors (RFC 9457)', () => {
  it('unknown route → 404 not_found without the query string', async () => {
    const res = await (await make()).inject({ method: 'GET', url: '/api/v1/missing?token=secret' })
    const body = expectProblem(res, 404, 'not_found')
    expect(body.instance).toBe('/api/v1/missing')
  })

  it('ProblemError keeps its status, slug and detail', async () => {
    const a = await make()
    a.get('/conflict', async () => {
      throw new ProblemError(
        409,
        'daily_already_played',
        'Daily already played',
        'Come back tomorrow',
      )
    })
    const body = expectProblem(
      await a.inject({ method: 'GET', url: '/conflict' }),
      409,
      'daily_already_played',
    )
    expect(body).toMatchObject({ title: 'Daily already played', detail: 'Come back tomorrow' })
  })

  it('unexpected errors → 500 internal_error without leaking the message', async () => {
    const a = await make()
    a.get('/boom', async () => {
      throw new Error('connection string postgres://user:pw@db')
    })
    const res = await a.inject({ method: 'GET', url: '/boom' })
    expectProblem(res, 500, 'internal_error')
    expect(res.body).not.toContain('postgres://')
  })

  it('a response that breaks its schema → 500, not a malformed body', async () => {
    const a = await make()
    a.get(
      '/bad-shape',
      { schema: { response: { 200: HealthResponse } } },
      async () => ({ status: 'nope' }) as never,
    )
    expectProblem(await a.inject({ method: 'GET', url: '/bad-shape' }), 500, 'internal_error')
  })

  it('response schemas strip fields that are not in the contract', async () => {
    const a = await make()
    a.get('/leaky', { schema: { response: { 200: HealthResponse } } }, async () => ({
      status: 'ok' as const,
      answers: ['Paris'],
    }))
    const res = await a.inject({ method: 'GET', url: '/leaky' })
    expect(res.json()).toEqual({ status: 'ok' })
  })
})

describe('test clock', () => {
  it('is not registered by default', async () => {
    const res = await (await make()).inject({ method: 'GET', url: TEST_CLOCK_PATH })
    expectProblem(res, 404, 'not_found')
  })

  it('is refused in production even if config validation were bypassed', async () => {
    const config = {
      ...loadConfig({}),
      NODE_ENV: 'production' as const,
      ENABLE_TEST_CLOCK: true,
      SESSION_TOKEN_PEPPER: 'p'.repeat(32),
    }
    const a = await make({}, config)
    const res = await a.inject({
      method: 'POST',
      url: TEST_CLOCK_PATH,
      headers: { 'sec-fetch-site': 'same-origin' },
      payload: { action: 'reset' },
    })
    expectProblem(res, 404, 'not_found')
    expect(a.clock.now()).toBe(T0)
  })

  it('uses the injected clock when disabled', async () => {
    expect((await make()).clock.now()).toBe(T0)
  })

  it('set, advance and reset drive app.clock', async () => {
    const a = await make({ ENABLE_TEST_CLOCK: 'true' })
    const post = (payload: object) => a.inject({ method: 'POST', url: TEST_CLOCK_PATH, payload })

    let res = await a.inject({ method: 'GET', url: TEST_CLOCK_PATH })
    expect(TestClockResponse.parse(res.json())).toEqual({
      now: '2026-12-09T10:00:00.000Z',
      frozen: false,
    })

    res = await post({ action: 'set', now: '2026-12-31T23:59:30+00:00' })
    expect(res.json()).toEqual({ now: '2026-12-31T23:59:30.000Z', frozen: true })
    expect(a.clock.now()).toBe(Date.parse('2026-12-31T23:59:30Z'))

    res = await post({ action: 'advance', ms: 45_000 })
    expect(res.json()).toEqual({ now: '2027-01-01T00:00:15.000Z', frozen: true })

    res = await post({ action: 'reset' })
    expect(res.json()).toEqual({ now: '2026-12-09T10:00:00.000Z', frozen: false })
  })

  it.each([
    [{ action: 'set', now: 'tomorrow' }, 'body/now'],
    [{ action: 'advance', ms: -1 }, 'body/ms'],
    [{ action: 'rewind' }, 'body'],
  ])('invalid body %j → 400 validation_failed', async (payload, path) => {
    const a = await make({ ENABLE_TEST_CLOCK: 'true' })
    const body = expectProblem(
      await a.inject({ method: 'POST', url: TEST_CLOCK_PATH, payload }),
      400,
      'validation_failed',
    )
    expect(body.errors?.some((e) => e.path.startsWith(path))).toBe(true)
  })

  it('malformed JSON → 400 bad_request', async () => {
    const a = await make({ ENABLE_TEST_CLOCK: 'true' })
    const res = await a.inject({
      method: 'POST',
      url: TEST_CLOCK_PATH,
      headers: { 'content-type': 'application/json' },
      payload: '{"action":',
    })
    expectProblem(res, 400, 'bad_request')
  })

  it('oversized bodies → 413 payload_too_large', async () => {
    const a = await make({ ENABLE_TEST_CLOCK: 'true' })
    const res = await a.inject({
      method: 'POST',
      url: TEST_CLOCK_PATH,
      payload: { action: 'reset', pad: 'x'.repeat(20_000) },
    })
    expectProblem(res, 413, 'payload_too_large')
  })
})

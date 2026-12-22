import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/platform/config'
import { createLatencyMonitor } from '../src/platform/latency'
import { ProblemError } from '../src/platform/problem'
import {
  createReporter,
  createSentryReporter,
  REPEAT_AFTER_MS,
  silentReporter,
  type Reporter,
} from '../src/platform/reporter'

const DSN = 'https://abc123@o1.ingest.de.sentry.io/42'

/** Stands in for Sentry: keeps each event it is sent. */
function fakeSentry() {
  const events: Record<string, unknown>[] = []
  const urls: string[] = []
  let now = 1_000_000
  const reporter = createSentryReporter({
    dsn: DSN,
    environment: 'staging',
    release: 'abc',
    clock: { now: () => now },
    fetch: async (url, init) => {
      urls.push(String(url))
      const body = init?.body as string | Uint8Array
      const text = typeof body === 'string' ? body : new TextDecoder().decode(body)
      // An envelope is lines of JSON: its header, then a header and a body per item.
      const lines = text.split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)
      if (lines[1]?.type === 'event' && lines[2]) events.push(lines[2])
      return new Response('{}')
    },
  })
  return { reporter, events, urls, advance: (ms: number) => (now += ms) }
}

describe('Sentry reporter (ADR-0023)', () => {
  it('sends the error, its cause, its tags and the deploy to the EU host', async () => {
    const s = fakeSentry()
    s.reporter.error(new Error('outer', { cause: new Error('inner') }), { route: 'GET /x' })
    await s.reporter.flush()
    expect(s.urls[0]).toMatch(/^https:\/\/o1\.ingest\.de\.sentry\.io\/api\/42\/envelope\//)
    expect(s.events).toHaveLength(1)
    expect(s.events[0]).toMatchObject({
      environment: 'staging',
      release: 'abc',
      level: 'error',
      tags: { route: 'GET /x' },
    })
    const { values } = s.events[0]?.exception as {
      values: { value: string; stacktrace?: { frames: { filename: string }[] } }[]
    }
    expect(values.map((v) => v.value).sort()).toEqual(['inner', 'outer'])
    expect(values.at(-1)?.stacktrace?.frames.at(-1)?.filename).toContain('reporter.test.ts')
  })

  it('never sends what a failed query was given, or anything about the player', async () => {
    const s = fakeSentry()
    s.reporter.error(
      new Error('job', {
        cause: new Error(
          'Failed query: update player_profile set username = $1\nparams: RealName,me@example.org\nand more',
        ),
      }),
    )
    await s.reporter.flush()
    const sent = JSON.stringify(s.events)
    expect(sent).toContain('update player_profile set username = $1')
    expect(sent).not.toMatch(/RealName|me@example\.org|and more/)
    expect(s.events[0]).not.toHaveProperty('user')
    expect(s.events[0]).not.toHaveProperty('request')
    expect(s.events[0]).not.toHaveProperty('server_name')
  })

  it('sends the same error once in ten minutes, and different ones each time', async () => {
    const s = fakeSentry()
    const down = () => s.reporter.error(new Error('connect refused'), { source: 'jobs' })
    down()
    down()
    s.reporter.error(new Error('something else'), { source: 'jobs' })
    s.advance(REPEAT_AFTER_MS - 1)
    down()
    await s.reporter.flush()
    expect(s.events).toHaveLength(2)
    s.advance(1)
    down()
    await s.reporter.flush()
    expect(s.events).toHaveLength(3)
  })

  it('groups an alert by its key, with its numbers', async () => {
    const s = fakeSentry()
    s.reporter.alert('slow-answers', 'The API is answering slowly', { p95Ms: 900 })
    await s.reporter.flush()
    expect(s.events[0]).toMatchObject({
      message: 'The API is answering slowly',
      level: 'error',
      fingerprint: ['alert', 'slow-answers'],
      extra: { p95Ms: 900 },
    })
  })

  it('is silent without a DSN', () => {
    expect(createReporter(loadConfig({ NODE_ENV: 'test' }), { now: () => 0 })).toBe(silentReporter)
  })

  it.each([
    ['another region', 'https://abc123@o1.ingest.us.sentry.io/42'],
    ['a look-alike host', 'https://abc123@o1.ingest.de.sentry.io.example.org/42'],
    ['no key', 'https://o1.ingest.de.sentry.io/42'],
  ])('refuses a DSN with %s', (_name, dsn) => {
    expect(() => loadConfig({ NODE_ENV: 'test', SENTRY_DSN: dsn })).toThrow(/SENTRY_DSN/)
    expect(loadConfig({ NODE_ENV: 'test', SENTRY_DSN: DSN }).SENTRY_DSN).toBe(DSN)
  })
})

describe('what the API reports', () => {
  let app: FastifyInstance | undefined
  afterEach(async () => {
    await app?.close()
    app = undefined
  })

  it('reports faults with the route pattern, and not requests it refused', async () => {
    const seen: [unknown, Record<string, string> | undefined][] = []
    let flushed = 0
    const reporter: Reporter = {
      ...silentReporter,
      error: (err, tags) => void seen.push([err, tags]),
      flush: async () => void flushed++,
    }
    app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), logger: false, reporter })
    const fault = new Error('boom')
    app.get('/things/:id', async () => {
      throw fault
    })
    app.get('/refused', async () => {
      throw new ProblemError(409, 'conflict', 'Conflict')
    })
    const res = await app.inject({ method: 'GET', url: '/things/secret-id?token=x' })
    await app.inject({ method: 'GET', url: '/refused' })
    await app.inject({ method: 'GET', url: '/missing' })
    expect(res.statusCode).toBe(500)
    expect(res.body).not.toContain('boom')
    expect(seen).toEqual([
      [fault, { route: 'GET /things/:id', requestId: res.headers['x-request-id'] }],
    ])
    await app.close()
    app = undefined
    expect(flushed).toBe(1)
  })
})

describe('latency monitor', () => {
  it('gives the 95th percentile of the window, then starts a new one', () => {
    const m = createLatencyMonitor(20)
    for (let ms = 100; ms >= 1; ms--) m.record(ms)
    expect(m.take()).toEqual({ p95Ms: 95, requests: 100 })
    expect(m.take()).toBeNull()
  })

  it('says nothing about a handful of requests', () => {
    const m = createLatencyMonitor(20)
    for (let i = 0; i < 19; i++) m.record(5_000)
    expect(m.take()).toBeNull()
  })
})

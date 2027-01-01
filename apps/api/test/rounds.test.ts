import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Problem, RoundView } from '@t10/contracts'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/platform/config'
import { generateOpenApi } from '../src/openapi'

const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const DAILY = { mode: 'daily', difficulty: 'easy' }

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

// No DATABASE_URL: anything that reaches the database answers 503, so other statuses prove the order of checks.
async function make(): Promise<FastifyInstance> {
  app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), logger: false })
  return app
}

const start = (a: FastifyInstance, body: unknown, headers: Record<string, string> = {}) =>
  a.inject({
    method: 'POST',
    url: '/api/v1/rounds',
    headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': randomUUID(), ...headers },
    payload: JSON.stringify(body),
  })

describe('POST /api/v1/rounds checks before any write', () => {
  it.each([
    ['daily mixed', { mode: 'daily', difficulty: 'mixed' }],
    ['daily with a client date', { ...DAILY, dateKey: '2026-12-09' }],
    ['unknown mode', { mode: 'versus', difficulty: 'easy' }],
    [
      'unlimited without categories',
      { mode: 'unlimited', difficulty: 'easy', categories: [], relaxed: false },
    ],
    [
      'unlimited bad category id',
      { mode: 'unlimited', difficulty: 'easy', categories: ['Geo Graphy'], relaxed: false },
    ],
    [
      'unlimited without relaxed',
      { mode: 'unlimited', difficulty: 'easy', categories: ['geography'] },
    ],
    [
      'unlimited unknown difficulty',
      { mode: 'unlimited', difficulty: 'expert', categories: ['geography'], relaxed: true },
    ],
    ['empty body', {}],
  ])('%s → 400 validation_failed, no cookie', async (_name, body) => {
    const res = await start(await make(), body)
    expect(res.statusCode).toBe(400)
    expect(Problem.parse(res.json()).type).toBe('validation_failed')
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it.each([
    ['missing', undefined],
    ['not a UUID', 'retry-1'],
  ])('Idempotency-Key %s → 400', async (_name, key) => {
    const a = await make()
    const res = await a.inject({
      method: 'POST',
      url: '/api/v1/rounds',
      headers: { ...JSON_SAME_ORIGIN, ...(key ? { 'idempotency-key': key } : {}) },
      payload: JSON.stringify(DAILY),
    })
    expect(res.statusCode).toBe(400)
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('CSRF: cross-site → 403, text/plain → 415', async () => {
    const a = await make()
    expect((await start(a, DAILY, { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403)
    expect((await start(a, DAILY, { 'content-type': 'text/plain' })).statusCode).toBe(415)
  })

  it('a valid request reaches the database (503 without one), no-store', async () => {
    const res = await start(await make(), DAILY)
    expect(res.statusCode).toBe(503)
    expect(res.headers['set-cookie']).toBeUndefined()
  })
})

describe('GET /api/v1/rounds/:id', () => {
  it('a non-UUID id → 400', async () => {
    const res = await (await make()).inject({ method: 'GET', url: '/api/v1/rounds/abc' })
    expect(res.statusCode).toBe(400)
  })

  it('no session → 404 round_not_found, never a cookie', async () => {
    const res = await (
      await make()
    ).inject({ method: 'GET', url: `/api/v1/rounds/${randomUUID()}` })
    expect(res.statusCode).toBe(404)
    expect(Problem.parse(res.json()).type).toBe('round_not_found')
    expect(res.headers['set-cookie']).toBeUndefined()
    expect(res.headers['cache-control']).toBe('no-store')
  })
})

describe('POST /api/v1/rounds/:id/actions checks before any write', () => {
  const act = (
    a: FastifyInstance,
    body: unknown,
    headers: Record<string, string> = {},
    id: string = randomUUID(),
  ) =>
    a.inject({
      method: 'POST',
      url: `/api/v1/rounds/${id}/actions`,
      headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': randomUUID(), ...headers },
      payload: JSON.stringify(body),
    })

  it.each([
    ['unknown type', { type: 'START', position: 0 }],
    ['SUBMIT without position', { type: 'SUBMIT', text: 'x' }],
    ['SUBMIT without text', { type: 'SUBMIT', position: 0 }],
    ['position out of range', { type: 'SKIP', position: 6 }],
    ['GOTO without target', { type: 'GOTO', position: 0 }],
    [
      'client time is not accepted',
      { type: 'SUBMIT', position: 0, text: 'x', sentAt: '2026-12-09T10:00:00Z' },
    ],
    ['huge text', { type: 'SUBMIT', position: 0, text: 'x'.repeat(1001) }],
  ])('%s → 400 validation_failed', async (_name, body) => {
    const res = await act(await make(), body)
    expect(res.statusCode).toBe(400)
    expect(Problem.parse(res.json()).type).toBe('validation_failed')
  })

  it('non-UUID round id or Idempotency-Key → 400', async () => {
    const a = await make()
    expect((await act(a, { type: 'FINISH' }, {}, 'abc')).statusCode).toBe(400)
    expect((await act(a, { type: 'FINISH' }, { 'idempotency-key': 'retry-1' })).statusCode).toBe(
      400,
    )
  })

  it('CSRF: cross-site → 403, text/plain → 415', async () => {
    const a = await make()
    expect((await act(a, { type: 'FINISH' }, { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(
      403,
    )
    expect((await act(a, { type: 'FINISH' }, { 'content-type': 'text/plain' })).statusCode).toBe(
      415,
    )
  })

  it('no session → 404 round_not_found, never a cookie', async () => {
    const res = await act(await make(), { type: 'SUBMIT', position: 0, text: 'Brazil' })
    expect(res.statusCode).toBe(404)
    expect(Problem.parse(res.json()).type).toBe('round_not_found')
    expect(res.headers['set-cookie']).toBeUndefined()
  })
})

describe('round leakage fitness (ADR-0010 §8)', () => {
  // Names that would carry the answer key, rankings or provenance. The pre-finish view must never declare them.
  const FORBIDDEN =
    /^(answers?|extraAnswers|canonical|aliases?|alias|sources?|url|value|ranking|rankings|methodology|metric|unit|order|verification|provenance)$/i

  function propertyNames(schema: unknown, out: string[] = []): string[] {
    if (Array.isArray(schema)) {
      for (const s of schema) propertyNames(s, out)
    } else if (schema && typeof schema === 'object') {
      for (const [k, v] of Object.entries(schema)) {
        if (k === 'properties' && v && typeof v === 'object') out.push(...Object.keys(v))
        propertyNames(v, out)
      }
    }
    return out
  }

  it('RoundView declares no answer, ranking, alias or source field', () => {
    // But for the one answer a round may have revealed (ADR-0055), and of that only its name and its rank.
    const { reveal, ...rest } = RoundView.shape
    const names = propertyNames(z.toJSONSchema(z.object(rest)))
    expect(names.length).toBeGreaterThan(10)
    expect(names.filter((n) => FORBIDDEN.test(n))).toEqual([])
    expect(propertyNames(z.toJSONSchema(reveal))).toEqual([
      'position',
      'answer',
      'rank',
      'canonical',
    ])
  })

  it('every round response in the OpenAPI document is RoundView or a Problem, except the reveal', async () => {
    type Op = {
      responses: Record<string, { content?: Record<string, { schema?: { $ref?: string } }> }>
    }
    const doc = JSON.parse(await generateOpenApi()) as { paths: Record<string, Record<string, Op>> }
    const ops = Object.entries(doc.paths).filter(([p]) => p.startsWith('/api/v1/rounds'))
    expect(ops.length).toBeGreaterThanOrEqual(2)
    for (const [path, methods] of ops) {
      // The reveal (ADR-0010 §8) is the only round response that may carry answers, and only after the end.
      const allowed =
        path === '/api/v1/rounds/{id}/results'
          ? /#\/components\/schemas\/(RoundResults|Problem)$/
          : /#\/components\/schemas\/(RoundView|Problem)$/
      for (const [method, op] of Object.entries(methods)) {
        for (const [status, res] of Object.entries(op.responses)) {
          for (const media of Object.values(res.content ?? {})) {
            expect(media.schema?.$ref, `${method} ${path} ${status}`).toMatch(allowed)
          }
        }
      }
    }
  })

  it('serialisation strips undeclared fields (an answer key on the view never reaches the client)', async () => {
    const a = await make()
    const view: RoundView & { answers: string[] } = {
      roundId: randomUUID(),
      mode: 'unlimited',
      dateKey: null,
      difficulty: 'easy',
      timing: 'relaxed',
      durationMs: null,
      startedAt: '2026-12-09T10:00:00.000Z',
      endsAt: null,
      pausedAt: null,
      restMaxMs: 15_000,
      serverNow: '2026-12-09T10:00:00.000Z',
      status: 'playing',
      endReason: null,
      current: 0,
      questions: [
        {
          position: 0,
          questionId: 'q',
          prompt: 'p',
          rankHint: 'h',
          categoryId: 'c',
          canonical: 'Alaska',
        } as RoundView['questions'][number],
      ],
      slots: [],
      score: 0,
      answers: ['Alaska'],
    }
    a.get('/leaky-round', { schema: { response: { 200: RoundView } } }, async () => view)
    const res = await a.inject({ method: 'GET', url: '/leaky-round' })
    expect(res.statusCode).toBe(200)
    expect(res.body).not.toContain('Alaska')
  })
})

import { describe, expect, it, vi } from 'vitest'
import { ApiClient, ApiError, NetworkError } from './client'
import { createApi, isTransient, roundToAdopt } from './endpoints'
import { dataSourceOf } from '../source'

const ROUND_ID = '01a25a3f-fe28-76a3-b0d0-d07e8e3d342b'
const view = {
  roundId: ROUND_ID,
  mode: 'daily',
  dateKey: '2026-12-09',
  difficulty: 'easy',
  timing: 'timed',
  durationMs: 120_000,
  startedAt: '2026-12-09T10:00:00.000Z',
  endsAt: '2026-12-09T10:02:00.000Z',
  pausedAt: null,
  restMaxMs: 15_000,
  serverNow: '2026-12-09T10:00:01.000Z',
  status: 'playing',
  endReason: null,
  current: 1,
  questions: [],
  slots: [],
  score: 0,
}

describe('createApi', () => {
  it('posts actions to the round with the caller’s Idempotency-Key and returns the view', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify(view), { status: 200 }),
    ) as unknown as typeof fetch
    const api = createApi(new ApiClient({ fetch: fetchImpl }))
    await expect(
      api.act(ROUND_ID, { type: 'CONTINUE', position: 1 }, 'key-1'),
    ).resolves.toMatchObject({ roundId: ROUND_ID, current: 1 })
    expect(fetchImpl).toHaveBeenCalledWith(
      `/api/v1/rounds/${ROUND_ID}/actions`,
      expect.objectContaining({
        method: 'POST',
        body: '{"type":"CONTINUE","position":1}',
        headers: expect.objectContaining({ 'idempotency-key': 'key-1' }),
      }),
    )
  })

  it('builds the history query only from what is given', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 }),
    ) as unknown as typeof fetch
    const api = createApi(new ApiClient({ fetch: fetchImpl }))
    await api.history()
    await api.history('abc', 10)
    expect(vi.mocked(fetchImpl).mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/me/history',
      '/api/v1/me/history?cursor=abc&limit=10',
    ])
  })
})

describe('error helpers', () => {
  const problem = (status: number, extra: object = {}) =>
    new ApiError(status, { type: 't', title: 't', status, ...extra })

  it('only undelivered requests are transient', () => {
    expect(isTransient(new NetworkError(null))).toBe(true)
    expect(isTransient(problem(503))).toBe(true)
    expect(isTransient(problem(429))).toBe(true)
    expect(isTransient(problem(409))).toBe(false)
    expect(isTransient(problem(422))).toBe(false)
  })

  it('roundToAdopt returns the round of a 409 only', () => {
    expect(roundToAdopt(problem(409, { round: view }))).toMatchObject({ roundId: ROUND_ID })
    expect(roundToAdopt(problem(409))).toBeNull()
    expect(roundToAdopt(problem(422, { round: view }))).toBeNull()
    expect(roundToAdopt(new Error('x'))).toBeNull()
  })
})

describe('dataSourceOf', () => {
  it.each([
    ['api', 'api'],
    ['local', 'local'],
    [undefined, 'local'],
    ['API', 'local'],
  ])('%s → %s', (value, expected) => {
    expect(dataSourceOf(value)).toBe(expected)
  })
})

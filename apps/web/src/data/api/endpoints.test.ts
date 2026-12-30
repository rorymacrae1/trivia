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

describe('lastDailyToday', () => {
  const status = { published: true, status: 'not-played', roundId: null, score: null }
  const today = {
    dateKey: '2026-12-09',
    serverNow: '2026-12-09T10:00:01.000Z',
    nextResetAt: '2026-12-10T00:00:00.000Z',
    difficulties: { easy: status, medium: status, hard: status },
    streak: { current: 0, longest: 0 },
  }
  /** Answers GETs with `today`, everything else with a round, or an empty 204 for a DELETE. */
  const answer = (init?: RequestInit) =>
    init?.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(init?.method === 'POST' ? view : today), { status: 200 })
  const setup = (fetchImpl = async (_url: string, init?: RequestInit) => answer(init)) =>
    createApi(new ApiClient({ fetch: fetchImpl as unknown as typeof fetch }))

  it('is what /daily/today last answered', async () => {
    const api = setup()
    expect(api.lastDailyToday()).toBeNull()
    await api.dailyToday()
    expect(api.lastDailyToday()).toEqual(today)
  })

  it.each<[string, (api: ReturnType<typeof createApi>) => Promise<unknown>]>([
    ['starting a round', (api) => api.startRound({ mode: 'daily', difficulty: 'easy' }, 'k')],
    ['a round action', (api) => api.act(ROUND_ID, { type: 'CONTINUE', position: 1 }, 'k')],
    ['signing out', (api) => api.signOut()],
    ['deleting the player', (api) => api.deleteMe()],
  ])('is forgotten after %s', async (_name, change) => {
    const api = setup()
    await api.dailyToday()
    await change(api)
    expect(api.lastDailyToday()).toBeNull()
  })

  it('leaves out an answer that was asked for before a change', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const api = setup(async (_url, init) => {
      if (init?.method === 'GET') await held
      return answer(init)
    })
    const asked = api.dailyToday()
    await api.act(ROUND_ID, { type: 'CONTINUE', position: 1 }, 'k')
    release()
    await asked
    expect(api.lastDailyToday()).toBeNull()
  })

  it('asks the server once when two parts of a screen ask together, and again afterwards', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => answer(init))
    const api = setup(fetchImpl)
    expect(await Promise.all([api.dailyToday(), api.dailyToday()])).toEqual([today, today])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await api.dailyToday()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('never shares a question that was asked before a change', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let gets = 0
    const api = setup(async (_url, init) => {
      if (init?.method === 'GET' && ++gets === 1) await held
      return answer(init)
    })
    const before = api.dailyToday()
    await api.act(ROUND_ID, { type: 'CONTINUE', position: 1 }, 'k')
    await api.dailyToday()
    expect(gets).toBe(2)
    release()
    await before
    expect(api.lastDailyToday()).toEqual(today)
  })
})

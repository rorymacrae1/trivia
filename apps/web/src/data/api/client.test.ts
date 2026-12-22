import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ApiClient, ApiError, ContractError, NetworkError, RequestTimeout } from './client'
import { ServerClock } from './serverClock'

const Thing = z.object({ ok: z.literal(true) })

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | 'network'

/** A fetch that plays `replies` in order and records every request. */
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; init: RequestInit }[] = []
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} })
    const next = replies.shift()
    if (next === undefined) throw new Error('no reply left')
    if (next === 'network') throw new TypeError('Failed to fetch')
    return new Response(next.status === 204 ? null : JSON.stringify(next.body ?? {}), {
      status: next.status,
      headers: next.headers,
    })
  })
  return { impl: impl as unknown as typeof fetch, calls }
}

function client(replies: Reply[], clock = new ServerClock()) {
  const f = fakeFetch(replies)
  const sleeps: number[] = []
  const c = new ApiClient({
    fetch: f.impl,
    clock,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    random: () => 0.5,
  })
  return { c, calls: f.calls, sleeps }
}

const headerOf = (init: RequestInit, name: string) =>
  (init.headers as Record<string, string> | undefined)?.[name]

describe('ApiClient', () => {
  it('GET: same-origin with the cookie, parsed against the contract', async () => {
    const { c, calls } = client([{ status: 200, body: { ok: true, extra: 'stripped' } }])
    await expect(c.get('/things', Thing)).resolves.toEqual({ ok: true })
    expect(calls[0]?.url).toBe('/api/v1/things')
    expect(calls[0]?.init).toMatchObject({ method: 'GET', credentials: 'same-origin' })
    expect(calls[0]?.init.body).toBeUndefined()
  })

  it('204 is null only where the caller allows it', async () => {
    const ok = client([{ status: 204 }])
    await expect(ok.c.get('/me', Thing, { allowNoContent: true })).resolves.toBeNull()
    const strict = client([{ status: 204 }])
    await expect(strict.c.get('/me', Thing)).rejects.toBeInstanceOf(ContractError)
  })

  it('a problem response is an ApiError carrying the problem; any other error body is http_error', async () => {
    const problem = { type: 'daily_not_published', title: 'Daily not published', status: 409 }
    const { c } = client([
      { status: 409, body: problem },
      { status: 418, body: 'teapot' },
    ])
    const err = await c.get('/x', Thing).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, type: 'daily_not_published', problem })
    await expect(c.get('/y', Thing)).rejects.toMatchObject({ status: 418, type: 'http_error' })
  })

  it('a 2xx body that breaks the contract is a ContractError, never trusted', async () => {
    const { c } = client([{ status: 200, body: { ok: 'yes' } }])
    await expect(c.get('/x', Thing)).rejects.toBeInstanceOf(ContractError)
  })

  it('a write with an Idempotency-Key retries network failures with the same key and backoff', async () => {
    const { c, calls, sleeps } = client(['network', 'network', { status: 200, body: { ok: true } }])
    await expect(
      c.send('POST', '/act', { a: 1 }, Thing, { idempotencyKey: 'k-1' }),
    ).resolves.toEqual({
      ok: true,
    })
    expect(calls).toHaveLength(3)
    expect(calls.map((x) => headerOf(x.init, 'idempotency-key'))).toEqual(['k-1', 'k-1', 'k-1'])
    expect(calls.every((x) => x.init.body === '{"a":1}')).toBe(true)
    // Full jitter: random() × base × 2^(attempt − 1), random fixed at 0.5.
    expect(sleeps).toEqual([150, 300])
  })

  it('a write without a key is never retried: it might have been applied', async () => {
    const { c, calls } = client(['network'])
    await expect(c.send('POST', '/x', {}, Thing)).rejects.toBeInstanceOf(NetworkError)
    expect(calls).toHaveLength(1)
  })

  it('502/503/504 are retried; after the last attempt the error surfaces', async () => {
    const { c, calls } = client([
      { status: 503 },
      { status: 200, body: { ok: true } },
      { status: 502 },
      { status: 503 },
      { status: 504 },
      {
        status: 503,
        body: { type: 'service_unavailable', title: 'Service unavailable', status: 503 },
      },
    ])
    await expect(c.get('/a', Thing)).resolves.toEqual({ ok: true })
    await expect(c.get('/b', Thing)).rejects.toMatchObject({
      status: 503,
      type: 'service_unavailable',
    })
    expect(calls).toHaveLength(6)
  })

  it('429 waits a short Retry-After and tries again; a long one surfaces at once', async () => {
    const limited = (after: string) => ({
      status: 429,
      body: { type: 'rate_limited', title: 'Too many requests', status: 429 },
      headers: { 'retry-after': after },
    })
    const short = client([limited('2'), { status: 200, body: { ok: true } }])
    await expect(short.c.get('/x', Thing)).resolves.toEqual({ ok: true })
    expect(short.sleeps).toEqual([2000])
    const long = client([limited('60')])
    await expect(long.c.get('/x', Thing)).rejects.toMatchObject({ status: 429 })
  })

  it('feeds every serverNow it sees, on success and inside a 409 round, to the server clock', async () => {
    let local = 1000
    const clock = new ServerClock({ now: () => local })
    const f = fakeFetch([
      { status: 200, body: { ok: true, serverNow: '1970-01-01T00:00:05.000Z' } },
    ])
    const c = new ApiClient({ fetch: f.impl, clock })
    // The request takes no local time here, so the midpoint is 1000 and the offset 4000.
    await c.get('/x', Thing)
    expect(clock.offset).toBe(4000)
    local = 2000
    expect(clock.now()).toBe(6000)

    const g = fakeFetch([
      {
        status: 409,
        body: {
          type: 'stale_position',
          title: 'Stale position',
          status: 409,
          round: { serverNow: '1970-01-01T00:00:09.000Z' },
        },
      },
    ])
    const clock2 = new ServerClock({ now: () => 1000 })
    await new ApiClient({ fetch: g.impl, clock: clock2 }).get('/y', Thing).catch(() => null)
    expect(clock2.offset).toBe(8000)
  })
})

describe('ApiClient time limit', () => {
  afterEach(() => vi.useRealTimers())

  /** A fetch whose first `dead` calls never answer, then `{ ok: true }`. Records each call's abort signal. */
  function stalling(dead: number, opts: { attempts?: number; timeoutMs?: number } = {}) {
    const signals: (AbortSignal | null | undefined)[] = []
    const impl = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      signals.push(init?.signal)
      if (signals.length <= dead) return new Promise<Response>(() => {})
      return Promise.resolve(new Response(JSON.stringify({ ok: true })))
    })
    const c = new ApiClient({
      fetch: impl as unknown as typeof fetch,
      sleep: async () => {},
      timeoutMs: 1000,
      ...opts,
    })
    return { c, signals }
  }

  it('an attempt with no answer is aborted at the limit and retried', async () => {
    vi.useFakeTimers()
    const { c, signals } = stalling(1)
    const got = c.get('/x', Thing)
    await vi.advanceTimersByTimeAsync(1000)
    await expect(got).resolves.toEqual({ ok: true })
    expect(signals).toHaveLength(2)
    expect(signals[0]?.aborted).toBe(true)
    expect(signals[1]?.aborted).toBe(false)
  })

  it('after the last attempt it is a NetworkError caused by a RequestTimeout', async () => {
    vi.useFakeTimers()
    const { c } = stalling(9, { attempts: 2 })
    const got = c.get('/x', Thing)
    const seen = expect(got).rejects.toSatisfy(
      (e) => e instanceof NetworkError && e.cause instanceof RequestTimeout,
    )
    await vi.advanceTimersByTimeAsync(2000)
    await seen
  })

  it('a body that never finishes counts too', async () => {
    vi.useFakeTimers()
    const impl = vi.fn(async () => new Response(new ReadableStream({ start() {} })))
    const c = new ApiClient({ fetch: impl as unknown as typeof fetch, attempts: 1, timeoutMs: 500 })
    const got = c.get('/x', Thing)
    const seen = expect(got).rejects.toBeInstanceOf(NetworkError)
    await vi.advanceTimersByTimeAsync(500)
    await seen
  })

  it('per-request limits: fewer attempts and a shorter time, never more attempts than the client allows', async () => {
    vi.useFakeTimers()
    const { c, signals } = stalling(9, { attempts: 4 })
    const got = c.send('POST', '/act', {}, Thing, {
      idempotencyKey: 'k',
      attempts: 2,
      timeoutMs: 200,
    })
    const seen = expect(got).rejects.toBeInstanceOf(NetworkError)
    await vi.advanceTimersByTimeAsync(400)
    await seen
    expect(signals).toHaveLength(2)

    const one = stalling(9, { attempts: 1 })
    const capped = one.c.send('POST', '/act', {}, Thing, { idempotencyKey: 'k', attempts: 5 })
    const seenCapped = expect(capped).rejects.toBeInstanceOf(NetworkError)
    await vi.advanceTimersByTimeAsync(1000)
    await seenCapped
    expect(one.signals).toHaveLength(1)
  })
})

describe('ServerClock', () => {
  it('offset = serverNow − midpoint of the request', () => {
    const clock = new ServerClock({ now: () => 0 })
    clock.observe(1000, 1200, 5100)
    expect(clock.offset).toBe(4000)
  })

  it('keeps the sample with the shortest round trip among the last 8', () => {
    const clock = new ServerClock({ now: () => 0 })
    clock.observe(0, 100, 1050) // rtt 100 → offset 1000
    clock.observe(0, 2000, 4000) // rtt 2000 → noisy, ignored
    expect(clock.offset).toBe(1000)
    clock.observe(0, 20, 1510) // rtt 20 → offset 1500, better
    expect(clock.offset).toBe(1500)
    for (let i = 0; i < 8; i++) clock.observe(0, 500, 2250) // rtt 500 → offset 2000; the old best ages out
    expect(clock.offset).toBe(2000)
  })

  it('ignores samples that cannot be right', () => {
    const clock = new ServerClock({ now: () => 0 })
    clock.observe(100, 50, 1000)
    clock.observe(0, 10, Number.NaN)
    expect(clock.offset).toBe(0)
  })
})

describe('bot check (ADR-0024 §2)', () => {
  const refused: Reply = {
    status: 403,
    body: { type: 'bot_check_required', title: 'Bot check', status: 403, siteKey: 'site-key' },
  }
  const ok: Reply = { status: 200, body: { ok: true } }
  const checked = (replies: Reply[], botCheck?: (siteKey: string) => Promise<string>) => {
    const f = fakeFetch(replies)
    const c = new ApiClient({ fetch: f.impl, ...(botCheck && { botCheck }) })
    return { calls: f.calls, sent: c.send('POST', '/rounds', {}, Thing, { idempotencyKey: 'k' }) }
  }

  it('runs the check with the key it was given and sends the same request again with the token', async () => {
    const botCheck = vi.fn(async () => 'token-1')
    const { sent, calls } = checked([refused, ok], botCheck)
    await expect(sent).resolves.toEqual({ ok: true })
    expect(botCheck).toHaveBeenCalledExactlyOnceWith('site-key')
    expect(headerOf(calls[0]?.init ?? {}, 'idempotency-key')).toBe('k')
    expect(headerOf(calls[1]?.init ?? {}, 'idempotency-key')).toBe('k')
    expect(headerOf(calls[1]?.init ?? {}, 'x-bot-check')).toBe('token-1')
  })

  it('gets one fresh token when the first is refused, then gives up', async () => {
    let n = 0
    const { sent, calls } = checked([refused, refused, refused], async () => `token-${++n}`)
    await expect(sent).rejects.toMatchObject({ type: 'bot_check_required' })
    expect(calls).toHaveLength(3)
    expect(headerOf(calls[2]?.init ?? {}, 'x-bot-check')).toBe('token-2')
  })

  it('a check that is blocked, or not available, is the refusal itself', async () => {
    const blocked = checked([refused], async () => Promise.reject(new Error('blocked')))
    await expect(blocked.sent).rejects.toMatchObject({ type: 'bot_check_required' })
    await expect(checked([refused]).sent).rejects.toMatchObject({ type: 'bot_check_required' })
  })
})

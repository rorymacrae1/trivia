import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RoundActionRequest, RoundView } from '@t10/contracts'
import { ApiClient } from '../../data/api/client'
import { ACTION_TIMEOUT_MS, createApi } from '../../data/api/endpoints'
import { ServerClock } from '../../data/api/serverClock'
import { ApiRoundSession, ApiRounds, stateOf } from './api'

const ROUND = '01a25a3f-fe28-76a3-b0d0-d07e8e3d3401'
const T0 = Date.parse('2026-12-09T10:00:00.000Z')
const iso = (t: number) => new Date(t).toISOString()

function view(over: Partial<RoundView> = {}): RoundView {
  return {
    roundId: ROUND,
    mode: 'daily',
    dateKey: '2026-12-09',
    difficulty: 'easy',
    timing: 'timed',
    durationMs: 120_000,
    startedAt: iso(T0),
    endsAt: iso(T0 + 120_000),
    pausedAt: null,
    restMaxMs: 15_000,
    serverNow: iso(T0),
    status: 'playing',
    endReason: null,
    current: 0,
    questions: Array.from({ length: 6 }, (_, position) => ({
      position,
      questionId: `q-${position}`,
      prompt: `Prompt ${position}`,
      rankHint: 'Ranked by size',
      categoryId: 'geo',
    })),
    slots: Array.from({ length: 6 }, (_, position) => ({
      position,
      status: 'unanswered' as const,
      skips: 0,
      feedback: null,
    })),
    score: 0,
    ...over,
  }
}

/**
 * A small stand-in for the server's round engine: enough of ADR-0006/0010 for these tests. "hit N" scores rank
 * N; anything else is not in the list.
 */
class FakeServer {
  round = view()
  now = T0
  /** Rounds started, and reads of the round. */
  starts = 0
  reads = 0
  requests: { body: RoundActionRequest; key: string }[] = []
  /** Next action requests fail without an answer (no response at all). */
  offline = 0
  /** Next requests get no answer at all (a dead connection): neither a response nor an error. */
  dead = 0
  /** Holds responses until `release()`. */
  private held: (() => void)[] = []
  hold = false

  release() {
    const all = this.held
    this.held = []
    for (const r of all) r()
  }

  private next(from: number): number | null {
    const s = this.round.slots
    for (let i = 1; i <= 6; i++) {
      const p = (from + i) % 6
      if (s[p]?.status !== 'answered' && p !== from) return p
    }
    return null
  }

  private apply(body: RoundActionRequest): { status: number; json: unknown } {
    const r = structuredClone(this.round)
    r.serverNow = iso(this.now)
    if (body.type !== 'FINISH' && body.position !== r.current) {
      return {
        status: 409,
        json: { type: 'stale_position', title: 'Stale', status: 409, round: r },
      }
    }
    const slot = r.slots[r.current]
    if (!slot) throw new Error('no slot')
    const moveOn = () => {
      const n = this.next(r.current)
      if (n === null) {
        r.status = 'finished'
        r.endReason = 'completed'
      } else r.current = n
    }
    switch (body.type) {
      case 'SUBMIT': {
        r.pausedAt = null
        const near = /^near (\d+)$/i.exec(body.text.trim())
        if (body.suggest && near) {
          this.round = r
          const suggestion = { kind: 'near', text: `hit ${near[1]}` }
          return { status: 200, json: { ...r, suggestion } }
        }
        const hit = /^hit (\d+)$/.exec(body.text.trim())
        const rank = hit ? Number(hit[1]) : null
        slot.status = 'answered'
        slot.feedback = rank
          ? { kind: 'ranked', rank, matched: `Answer ${rank}`, points: rank }
          : { kind: 'none', points: 0 }
        r.score += rank ?? 0
        moveOn()
        if (r.status === 'playing') r.pausedAt = iso(this.now)
        break
      }
      case 'HELP':
        if (body.kind === 'reveal')
          r.reveal ??= { position: r.current, answer: { rank: 2, canonical: 'Answer 2' } }
        break
      case 'SKIP':
        slot.status = 'skipped'
        slot.skips++
        moveOn()
        break
      case 'CONTINUE':
        if (r.pausedAt) {
          const credit = Math.min(this.now - Date.parse(r.pausedAt), 15_000)
          r.endsAt = iso(Date.parse(r.endsAt ?? '') + credit)
          r.pausedAt = null
        }
        break
      case 'FINISH':
        r.status = 'finished'
        r.endReason = 'ended'
        break
      case 'EXPIRE':
        if (this.now < Date.parse(r.endsAt ?? '')) break
        if (body.draft) {
          slot.status = 'answered'
          slot.feedback = { kind: 'none', points: 0 }
        }
        r.status = 'finished'
        r.endReason = 'expired'
        break
      default:
        break
    }
    this.round = r
    return { status: 200, json: r }
  }

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (this.dead > 0) {
      this.dead--
      return new Promise<Response>(() => {})
    }
    if (this.offline > 0) {
      this.offline--
      throw new TypeError('Failed to fetch')
    }
    if (this.hold) await new Promise<void>((resolve) => this.held.push(resolve))
    const path = url.replace('/api/v1', '')
    if (init?.method === 'POST' && path === `/rounds/${ROUND}/actions`) {
      const body = JSON.parse(String(init.body)) as RoundActionRequest
      const headers = init.headers as Record<string, string>
      this.requests.push({ body, key: headers['idempotency-key'] ?? '' })
      const { status, json } = this.apply(body)
      return new Response(JSON.stringify(json), {
        status,
        headers: {
          'content-type': status === 200 ? 'application/json' : 'application/problem+json',
        },
      })
    }
    if (init?.method === 'POST' && path === '/rounds') {
      this.starts++
      return new Response(JSON.stringify({ ...this.round, serverNow: iso(this.now) }), {
        status: 201,
      })
    }
    if (path === `/rounds/${ROUND}`) {
      this.reads++
      return new Response(JSON.stringify({ ...this.round, serverNow: iso(this.now) }))
    }
    return new Response(JSON.stringify({ type: 'not_found', title: 'Not found', status: 404 }), {
      status: 404,
    })
  }
}

let server: FakeServer

function setup(initial: RoundView = view()) {
  server = new FakeServer()
  server.round = initial
  const clock = new ServerClock({ now: () => server.now })
  const api = createApi(
    new ApiClient({
      fetch: server.fetch as unknown as typeof fetch,
      clock,
      attempts: 1,
    }),
  )
  const session = new ApiRoundSession(api, initial)
  const disconnect = session.connect()
  return { api, session, disconnect }
}

/** Lets queued promises (fetch, queue, session) run. */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  await vi.advanceTimersByTimeAsync(0)
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('stateOf', () => {
  it('projects the server view onto a RoundState Gameplay can render', () => {
    const v = view({
      current: 2,
      pausedAt: iso(T0 + 5000),
      slots: [
        {
          position: 0,
          status: 'answered',
          skips: 0,
          feedback: { kind: 'ranked', rank: 3, matched: 'Everest', points: 3 },
        },
        { position: 1, status: 'skipped', skips: 1, feedback: null },
        { position: 2, status: 'unanswered', skips: 0, feedback: null },
        {
          position: 3,
          status: 'answered',
          skips: 0,
          feedback: { kind: 'extra', rank: 12, points: 0 },
        },
        { position: 4, status: 'unanswered', skips: 0, feedback: null },
        { position: 5, status: 'unanswered', skips: 0, feedback: null },
      ],
    })
    const s = stateOf(v, {
      inputs: new Map([[3, 'k3']]),
      at: new Map([
        [0, 1000],
        [1, 2000],
      ]),
    })
    expect(s).toMatchObject({
      phase: 'playing',
      config: { roundId: 'daily-easy', mode: 'daily', dateKey: '2026-12-09', durationMs: 120_000 },
      startedAt: T0,
      endsAt: T0 + 120_000,
      pausedAt: T0 + 5000,
      current: 2,
      draft: '',
    })
    expect(s.config.questions.map((q) => [q.id, q.prompt, q.answers.length])).toContainEqual([
      'q-0',
      'Prompt 0',
      0,
    ])
    expect(s.slots[0]?.record).toMatchObject({
      input: 'Everest',
      points: 3,
      atMs: 1000,
      result: { kind: 'ranked', rank: 3, entry: { canonical: 'Everest' } },
    })
    expect(s.slots[1]).toMatchObject({ status: 'skipped', skips: 1, lastSkipAtMs: 2000 })
    // The reserve answer's name stays on the server until the end: the player's words stand in.
    expect(s.slots[3]?.record?.result).toMatchObject({ kind: 'extra', entry: { canonical: 'k3' } })
  })
})

describe('ApiRoundSession', () => {
  it('skips at once, then sends the skip with the position it was made from', async () => {
    const { session } = setup()
    server.hold = true
    session.act({ type: 'SKIP', now: T0 + 1000 })
    expect(session.status().state.current).toBe(1)
    expect(session.status().state.slots[0]?.status).toBe('skipped')
    session.act({ type: 'SKIP', now: T0 + 2000 })
    expect(session.status().state.current).toBe(2)
    server.hold = false
    server.release()
    await flush()
    await flush()
    expect(server.requests.map((r) => r.body)).toEqual([
      { type: 'SKIP', position: 0 },
      { type: 'SKIP', position: 1 },
    ])
    expect(session.status().state.current).toBe(2)
    expect(new Set(server.requests.map((r) => r.key)).size).toBe(2)
  })

  it('checks an answer with the server, then returns its record and the rest it started', async () => {
    const { session } = setup()
    session.act({ type: 'SET_DRAFT', text: 'hit 7' })
    expect(session.status().state.draft).toBe('hit 7')
    server.hold = true
    server.now = T0 + 4000
    const answered = session.submit('hit 7', T0 + 4000)
    await flush()
    expect(session.status().checking).toBe(true)
    expect(session.status().state.draft).toBe('')
    server.hold = false
    server.release()
    expect(await answered).toMatchObject({
      kind: 'scored',
      record: { input: 'hit 7', points: 7, atMs: 4000, result: { kind: 'ranked', rank: 7 } },
    })
    const s = session.status()
    expect(s.checking).toBe(false)
    expect(s.state.current).toBe(1)
    expect(s.state.pausedAt).toBe(T0 + 4000)

    // Continue ends the rest, crediting the time spent on the reveal.
    server.now = T0 + 9000
    session.act({ type: 'CONTINUE', now: T0 + 9000 })
    expect(session.status().state.pausedAt).toBeNull()
    expect(session.status().state.endsAt).toBe(T0 + 125_000)
    await flush()
    expect(server.requests.at(-1)?.body).toEqual({ type: 'CONTINUE', position: 1 })
    expect(session.status().state.endsAt).toBe(T0 + 125_000)
  })

  describe('suggestions (ADR-0033)', () => {
    it('puts a near answer in the box, scores nothing, then scores it once confirmed', async () => {
      const { session } = setup(view({ suggestion: null }))
      expect(await session.submit('near 7', T0 + 1000)).toEqual({
        kind: 'suggested',
        suggestion: { kind: 'near', text: 'hit 7' },
      })
      const { state, checking } = session.status()
      expect(checking).toBe(false)
      expect(state).toMatchObject({ current: 0, draft: 'hit 7', pausedAt: null })
      expect(state.slots[0]).toMatchObject({ status: 'unanswered', record: null })
      expect(await session.submit(state.draft, T0 + 2000)).toMatchObject({
        kind: 'scored',
        record: { input: 'hit 7', points: 7 },
      })
    })

    it('typing the same thing again asks for it to be scored as it is', async () => {
      const { session } = setup(view({ suggestion: null }))
      await session.submit('near 7', T0 + 1000)
      expect(await session.submit(' Near 7 ', T0 + 2000)).toMatchObject({
        record: { points: 0, result: { kind: 'none' } },
      })
      expect(server.requests.map((r) => 'suggest' in r.body)).toEqual([true, false])
    })

    it('never asks a server that predates suggestions, which would refuse the request', async () => {
      const { session } = setup()
      expect(await session.submit('near 7', T0 + 1000)).toMatchObject({ kind: 'scored' })
      expect(server.requests[0]?.body).toEqual({ type: 'SUBMIT', position: 0, text: 'near 7' })
    })
  })

  describe('a revealed answer (ADR-0055)', () => {
    const reveal = { type: 'HELP', kind: 'reveal', now: T0 + 1000 } as const

    it('shows at once that it is coming, and a second tap sends nothing', async () => {
      const { session } = setup(view({ difficulty: 'medium', reveal: null }))
      server.hold = true
      session.act(reveal)
      session.act({ ...reveal, now: T0 + 1100 })
      expect(session.status().state.reveal).toEqual({ position: 0 })
      server.hold = false
      server.release()
      await flush()
      expect(session.status().state.reveal).toEqual({
        position: 0,
        answer: { rank: 2, canonical: 'Answer 2' },
      })
      expect(server.requests.map((r) => r.body)).toEqual([
        { type: 'HELP', position: 0, kind: 'reveal' },
      ])
    })

    it('arrives once the connection is back, sent again under the same key', async () => {
      const { session } = setup(view({ difficulty: 'medium', reveal: null }))
      server.offline = 1
      session.act(reveal)
      await flush()
      expect(session.status().state.reveal).toEqual({ position: 0 })
      await vi.advanceTimersByTimeAsync(5000)
      expect(session.status().state.reveal?.answer?.canonical).toBe('Answer 2')
      expect(server.requests).toHaveLength(1)
    })

    it('is never asked of a server that predates it', () => {
      const { session } = setup(view({ difficulty: 'medium' }))
      session.act(reveal)
      expect(server.requests).toEqual([])
    })
  })

  it('ignores other actions while an answer is being checked', async () => {
    const { session } = setup()
    server.hold = true
    const answered = session.submit('nope', T0 + 1000)
    session.act({ type: 'SKIP', now: T0 + 1100 })
    expect(await session.submit('again', T0 + 1200)).toBeNull()
    server.hold = false
    server.release()
    expect(await answered).toMatchObject({ record: { result: { kind: 'none' }, points: 0 } })
    expect(server.requests.map((r) => r.body.type)).toEqual(['SUBMIT'])
  })

  it('adopts the server’s round on stale_position and drops the actions built on the old one', async () => {
    const { session } = setup()
    // Another tab already skipped question 0.
    server.round = { ...server.round, current: 1 }
    server.round.slots[0] = { position: 0, status: 'skipped', skips: 1, feedback: null }
    session.act({ type: 'SKIP', now: T0 + 1000 })
    session.act({ type: 'SKIP', now: T0 + 2000 })
    await flush()
    await flush()
    expect(server.requests.map((r) => r.body)).toEqual([{ type: 'SKIP', position: 0 }])
    expect(session.status().state.current).toBe(1)
    expect(session.status().state.slots[1]?.status).toBe('unanswered')
  })

  it('goes offline when an action can’t be delivered, then re-sends it with the same key', async () => {
    const { session } = setup()
    server.offline = 1
    session.act({ type: 'SKIP', now: T0 + 1000 })
    await flush()
    expect(session.status().offline).toBe(true)
    expect(session.status().state.current).toBe(1)
    expect(server.requests).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2000)
    await flush()
    expect(session.status().offline).toBe(false)
    expect(server.requests.map((r) => r.body)).toEqual([{ type: 'SKIP', position: 0 }])
  })

  it('an answer the server never acknowledges shows Reconnecting… after the time limit, then goes through', async () => {
    const { session } = setup()
    server.dead = 1
    const record = session.submit('hit 4', T0 + 1000)
    await flush()
    expect(session.status()).toMatchObject({ checking: true, offline: false })
    // Without a time limit this would wait forever, with no "Reconnecting…".
    await vi.advanceTimersByTimeAsync(ACTION_TIMEOUT_MS)
    await flush()
    expect(session.status()).toMatchObject({ checking: true, offline: true })
    await vi.advanceTimersByTimeAsync(2000)
    await flush()
    expect(await record).toMatchObject({ record: { points: 4 } })
    expect(session.status()).toMatchObject({ checking: false, offline: false })
    expect(server.requests.map((r) => r.body.type)).toEqual(['SUBMIT'])
  })

  it('finishes: settled once the server confirms', async () => {
    const { session } = setup()
    server.hold = true
    session.act({ type: 'FINISH', now: T0 + 1000 })
    expect(session.status().state).toMatchObject({ phase: 'finished', endReason: 'ended' })
    expect(session.status().settled).toBe(false)
    server.hold = false
    server.release()
    await flush()
    expect(session.status().settled).toBe(true)
    expect(session.resultsPath).toBe(`/play/${ROUND}/results`)
  })

  it('sends the draft with EXPIRE, and asks again when the server’s deadline hasn’t passed yet', async () => {
    const { session } = setup()
    session.act({ type: 'SET_DRAFT', text: 'late' })
    // Our clock says time is up; the server's is 300 ms behind.
    server.now = T0 + 119_700
    session.act({ type: 'EXPIRE', now: T0 + 120_000 })
    expect(session.status()).toMatchObject({ checking: true, state: { phase: 'finished' } })
    await flush()
    expect(server.requests.at(-1)?.body).toEqual({ type: 'EXPIRE', position: 0, draft: 'late' })
    // Still shown as over while the server catches up.
    expect(session.status().state.phase).toBe('finished')
    expect(session.status().settled).toBe(false)
    server.now = T0 + 120_100
    await vi.advanceTimersByTimeAsync(750)
    await flush()
    expect(server.requests.map((r) => r.body.type)).toEqual(['EXPIRE', 'EXPIRE'])
    expect(session.status()).toMatchObject({
      checking: false,
      settled: true,
      state: { phase: 'finished', endReason: 'expired' },
    })
    expect(session.status().state.slots[0]?.record).toMatchObject({
      input: 'late',
      atMs: 120_000,
    })
  })

  describe('half-typed answer', () => {
    beforeEach(() => window.localStorage.clear())

    it('survives a reload on the same question', () => {
      const { api, session } = setup()
      session.act({ type: 'SET_DRAFT', text: 'mount ever' })
      const reloaded = new ApiRoundSession(api, server.round)
      reloaded.connect()
      expect(reloaded.status().state.draft).toBe('mount ever')
    })

    it('is dropped once the question moves on, and after a submit', async () => {
      const { api, session } = setup()
      session.act({ type: 'SET_DRAFT', text: 'mount ever' })
      session.act({ type: 'SKIP', now: T0 + 1000 })
      await flush()
      expect(new ApiRoundSession(api, server.round).status().state.draft).toBe('')
      session.act({ type: 'SET_DRAFT', text: 'k2' })
      void session.submit('k2', T0 + 2000)
      await flush()
      expect(new ApiRoundSession(api, server.round).status().state.draft).toBe('')
    })

    it('is never shown in another round', () => {
      const { api, session } = setup()
      session.act({ type: 'SET_DRAFT', text: 'mount ever' })
      const other = new ApiRoundSession(api, { ...server.round, roundId: 'other-round' })
      expect(other.status().state.draft).toBe('')
    })
  })

  it('does nothing while disconnected', async () => {
    const { session, disconnect } = setup()
    disconnect()
    session.act({ type: 'SKIP', now: T0 + 1000 })
    expect(await session.submit('hit 1', T0 + 1000)).toBeNull()
    await flush()
    expect(server.requests).toHaveLength(0)
    session.connect()
    session.act({ type: 'SKIP', now: T0 + 1000 })
    await flush()
    expect(server.requests).toHaveLength(1)
  })
})

describe('ApiRounds', () => {
  const daily = (status: 'not-played' | 'playing' | 'finished', published = true) => ({
    dateKey: '2026-12-09',
    serverNow: iso(T0 + 30_000),
    nextResetAt: '2026-12-10T00:00:00.000Z',
    difficulties: {
      easy: {
        published,
        status,
        roundId: status === 'not-played' ? null : ROUND,
        score: status === 'finished' ? 21 : null,
      },
      medium: { published: true, status: 'not-played', roundId: null, score: null },
      hard: { published: true, status: 'not-played', roundId: null, score: null },
    },
    streak: { current: 0, longest: 0 },
  })

  function rounds(routes: Record<string, { status?: number; json: unknown }>) {
    const calls: { url: string; init?: RequestInit }[] = []
    const fetchImpl = async (url: string, init?: RequestInit) => {
      calls.push({ url, ...(init && { init }) })
      const key = `${init?.method ?? 'GET'} ${url.replace('/api/v1', '')}`
      const hit = routes[key]
      return new Response(
        JSON.stringify(hit?.json ?? { type: 'not_found', title: 'Not found', status: 404 }),
        { status: hit ? (hit.status ?? 200) : 404 },
      )
    }
    const api = createApi(
      new ApiClient({
        fetch: fetchImpl as unknown as typeof fetch,
        clock: new ServerClock({ now: () => T0 + 30_000 }),
        attempts: 1,
      }),
    )
    return { gateway: new ApiRounds(api), calls }
  }

  it('inspect: played, resume with the server’s time left, ready, unpublished, invalid', async () => {
    expect(
      await rounds({ 'GET /daily/today': { json: daily('finished') } }).gateway.inspect(
        'daily-easy',
      ),
    ).toEqual({ kind: 'played', score: 21, maxScore: 60, dateKey: '2026-12-09' })
    expect(
      await rounds({
        'GET /daily/today': { json: daily('playing') },
        [`GET /rounds/${ROUND}`]: { json: view({ serverNow: iso(T0 + 30_000) }) },
      }).gateway.inspect('daily-easy'),
    ).toEqual({ kind: 'resume', remainingMs: 90_000 })
    expect(
      await rounds({ 'GET /daily/today': { json: daily('not-played') } }).gateway.inspect(
        'daily-easy',
      ),
    ).toEqual({ kind: 'ready' })
    expect(
      await rounds({ 'GET /daily/today': { json: daily('not-played', false) } }).gateway.inspect(
        'daily-easy',
      ),
    ).toEqual({ kind: 'unavailable' })
    expect(await rounds({}).gateway.inspect('unl-mixed')).toEqual({ kind: 'ready' })
    expect(await rounds({}).gateway.inspect('nope')).toEqual({ kind: 'invalid' })
  })

  it('start: plays at the server’s round id; maps refusals to reasons', async () => {
    const ok = rounds({ 'POST /rounds': { status: 201, json: view() } })
    expect(await ok.gateway.start('unl-mixed', { categories: ['geo'], relaxed: true })).toEqual({
      kind: 'started',
      playPath: `/play/${ROUND}`,
    })
    expect(JSON.parse(String(ok.calls[0]?.init?.body))).toEqual({
      mode: 'unlimited',
      difficulty: 'mixed',
      categories: ['geo'],
      relaxed: true,
    })
    const problem = (type: string, status = 409) => ({
      'POST /rounds': { status, json: { type, title: type, status } },
    })
    const reason = async (type: string, status?: number) =>
      (await rounds(problem(type, status)).gateway.start('daily-easy', {
        categories: [],
        relaxed: false,
      })) as { reason: string }
    expect((await reason('daily_already_played')).reason).toBe('played')
    expect((await reason('daily_not_published')).reason).toBe('unavailable')
    expect((await reason('not_enough_questions')).reason).toBe('pool')
    expect((await reason('internal_error', 500)).reason).toBe('error')
  })

  it('open: a running round, a finished one, an abandoned one, a route id and an unknown id', async () => {
    const at = (v: RoundView) => rounds({ [`GET /rounds/${ROUND}`]: { json: v } }).gateway
    expect((await at(view()).open(ROUND)).kind).toBe('playing')
    expect(await at(view({ status: 'finished', endReason: 'ended' })).open(ROUND)).toEqual({
      kind: 'finished',
      resultsPath: `/play/${ROUND}/results`,
    })
    expect(
      await at(
        view({ status: 'abandoned', endReason: 'expired', mode: 'unlimited', dateKey: null }),
      ).open(ROUND),
    ).toEqual({ kind: 'none', introPath: '/play/unl-easy/intro' })
    expect(await rounds({}).gateway.open('daily-easy')).toEqual({
      kind: 'none',
      introPath: '/play/daily-easy/intro',
    })
    expect(await rounds({}).gateway.open(ROUND)).toEqual({ kind: 'invalid' })
    expect(await rounds({}).gateway.open('nope')).toEqual({ kind: 'invalid' })
  })
})

describe('ApiRounds: from Start to the first question (ADR-0052)', () => {
  const start = (rounds: ApiRounds) =>
    rounds.start('daily-easy', { categories: ['geo'], relaxed: false })

  it('opens the round it just started without asking for the questions again', async () => {
    const { api } = setup(view({ pausedAt: iso(T0) }))
    const rounds = new ApiRounds(api)
    expect(await start(rounds)).toEqual({ kind: 'started', playPath: `/play/${ROUND}` })
    const opened = await rounds.open(ROUND)
    expect(
      opened.kind === 'playing' && opened.session.status().state.config.questions,
    ).toHaveLength(6)
    expect(server.reads).toBe(0)
  })

  it('asks the server when the round is opened a second time, or long after it was started', async () => {
    const { api } = setup(view({ pausedAt: iso(T0) }))
    const rounds = new ApiRounds(api)
    await start(rounds)
    await rounds.open(ROUND)
    await rounds.open(ROUND)
    expect(server.reads).toBe(1)
    await start(rounds)
    server.now += 60_000
    await rounds.open(ROUND)
    expect(server.reads).toBe(2)
  })

  it('CONTINUE gives back the time the questions took to arrive', async () => {
    const { session } = setup(view({ pausedAt: iso(T0) }))
    server.now = T0 + 12_000
    session.act({ type: 'CONTINUE', now: T0 + 12_000 })
    expect(session.status().state).toMatchObject({ pausedAt: null, endsAt: T0 + 132_000 })
    await flush()
    expect(server.requests.map((r) => r.body)).toEqual([{ type: 'CONTINUE', position: 0 }])
    expect(session.status().state).toMatchObject({ pausedAt: null, endsAt: T0 + 132_000 })
  })

  it.each([
    ['starting', (rounds: ApiRounds) => start(rounds)],
    ['opening', (rounds: ApiRounds) => rounds.open(ROUND)],
  ])('%s a round retries a lost reply after the short limit', async (_name, ask) => {
    setup()
    const api = createApi(
      new ApiClient({ fetch: server.fetch as unknown as typeof fetch, random: () => 0 }),
    )
    server.dead = 1
    let done = false
    void ask(new ApiRounds(api)).then(() => (done = true))
    // The limit, and the short pause before asking again.
    await vi.advanceTimersByTimeAsync(ACTION_TIMEOUT_MS + 500)
    await flush()
    expect(done).toBe(true)
  })
})

describe('ApiRounds: the bot check runs ahead of the round (ADR-0053)', () => {
  const MINUTE = 60_000

  function ahead(check: (key: string, signal?: AbortSignal) => Promise<string>) {
    let now = T0
    const tokens: (string | null)[] = []
    const botCheck = vi.fn(check)
    const fetchImpl = async (_url: string, init?: RequestInit) => {
      const token = new Headers(init?.headers).get('x-bot-check')
      tokens.push(token)
      return token
        ? new Response(JSON.stringify(view()), { status: 201 })
        : new Response(
            JSON.stringify({
              type: 'bot_check_required',
              title: 'Bot check',
              status: 403,
              siteKey: 'site-key',
            }),
            { status: 403 },
          )
    }
    const client = new ApiClient({
      fetch: fetchImpl as unknown as typeof fetch,
      clock: new ServerClock({ now: () => now }),
      botCheck,
    })
    const rounds = new ApiRounds(createApi(client))
    return {
      rounds,
      botCheck,
      tokens,
      start: () => rounds.start('daily-easy', { categories: [], relaxed: false }),
      pass: (ms: number) => (now += ms),
    }
  }

  it('starts at the first try, with the token it already has', async () => {
    const t = ahead(async () => 'early')
    t.rounds.prepare('site-key')
    expect(await t.start()).toMatchObject({ kind: 'started' })
    expect(t.tokens).toEqual(['early'])
  })

  it('waits for a check still running instead of starting a second one', async () => {
    let pass: (token: string) => void = () => {}
    const t = ahead(() => new Promise((resolve) => (pass = resolve)))
    t.rounds.prepare('site-key')
    const started = t.start()
    t.rounds.prepare('site-key')
    pass('late')
    expect(await started).toMatchObject({ kind: 'started' })
    expect(t.botCheck).toHaveBeenCalledTimes(1)
    expect(t.tokens).toEqual(['late'])
  })

  it('checks again at Start when the early check failed', async () => {
    let n = 0
    const t = ahead(async () => (++n === 1 ? Promise.reject(new Error('blocked')) : 'second'))
    t.rounds.prepare('site-key')
    expect(await t.start()).toMatchObject({ kind: 'started' })
    expect(t.tokens).toEqual([null, 'second'])
  })

  it('renews a token that is close to running out, and keeps one that is not', async () => {
    let n = 0
    const t = ahead(async () => `token-${++n}`)
    t.rounds.prepare('site-key')
    await flush()
    t.pass(MINUTE)
    t.rounds.prepare('site-key')
    expect(t.botCheck).toHaveBeenCalledTimes(1)
    t.pass(4 * MINUTE)
    t.rounds.prepare('site-key')
    await t.start()
    expect(t.tokens).toEqual(['token-2'])
  })

  it('never sends a token that has run out', async () => {
    let n = 0
    const t = ahead(async () => `token-${++n}`)
    t.rounds.prepare('site-key')
    await flush()
    t.pass(5 * MINUTE)
    await t.start()
    expect(t.tokens).toEqual([null, 'token-2'])
  })

  it('runs no more checks once the player exists', async () => {
    const t = ahead(async () => 'early')
    t.rounds.prepare('site-key')
    await t.start()
    t.rounds.prepare('site-key')
    expect(t.botCheck).toHaveBeenCalledTimes(1)
  })

  it('stops a running check when the player leaves', async () => {
    let signal: AbortSignal | undefined
    const t = ahead((_key, s) => {
      signal = s
      return new Promise(() => {})
    })
    t.rounds.prepare('site-key')
    t.rounds.dropPrepared()
    expect(signal?.aborted).toBe(true)
  })

  it('creates no round for a player who left while the check was running', async () => {
    const t = ahead(
      (_key, signal) =>
        new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error()))),
    )
    t.rounds.prepare('site-key')
    const started = t.start()
    t.rounds.dropPrepared()
    expect(await started).toMatchObject({ kind: 'failed' })
    expect(t.tokens).toEqual([])
  })
})

describe('ApiRoundSession: waiting for the network is free (ADR-0054)', () => {
  const bodies = () => server.requests.map((r) => r.body)

  it('says when the answer was locked in and when its result was shown', async () => {
    const { session } = setup(view({ creditsWaits: true }))
    server.round = view({ creditsWaits: true })
    server.hold = true
    const answered = session.submit('hit 3', T0 + 4_000)
    await flush()
    server.now = T0 + 10_000
    server.hold = false
    server.release()
    await answered
    // The rest runs from when the player saw the result, as the server will count it.
    expect(session.status().state.pausedAt).toBeGreaterThanOrEqual(T0 + 10_000 - 1)
    session.act({ type: 'CONTINUE', now: T0 + 11_000 })
    await flush()
    expect(bodies()).toEqual([
      { type: 'SUBMIT', position: 0, text: 'hit 3', at: iso(T0 + 4_000) },
      { type: 'CONTINUE', position: 1, at: expect.any(String) },
    ])
  })

  it('says nothing to a server that does not ask', async () => {
    const { session } = setup()
    await session.submit('hit 3', T0 + 4_000)
    session.act({ type: 'CONTINUE', now: T0 + 5_000 })
    await flush()
    expect(bodies()).toEqual([
      { type: 'SUBMIT', position: 0, text: 'hit 3' },
      { type: 'CONTINUE', position: 1 },
    ])
  })
})

import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { MeResponse, Problem, RoundResults, RoundView } from '@t10/contracts'
import {
  REST_MAX_MS,
  START_WAIT_MAX_MS,
  createRound,
  deadlineAt,
  mulberry32,
  roundReducer,
  roundScore,
  type Question,
  type RoundAction,
  type RoundState,
} from '@t10/domain'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { BANK, EMPTY, MAIN, OTHER, SHARED_TITLES, seedRoundContent, template } from './fixtures'

const templateUrl = inject('databaseUrl')

const TODAY = '2026-12-09'
const T0 = Date.parse(`${TODAY}T10:00:00Z`)
const WEEK = 7 * 86_400_000
const GRACE = 2000
const EASY_MS = 180_000
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const PROPERTY_SEQUENCES = 500

const rank = (n: number) => template.answers.find((a) => a.rank === n)?.canonical ?? ''
const alias = template.answers.flatMap((a) => a.aliases.map((x) => ({ rank: a.rank, text: x })))[0]
const extra = template.extraAnswers[0]

/** Answer-key strings; a pre-finish response may contain only the player's own matched canonicals. */
const SECRETS = [
  ...new Set(
    BANK.flatMap((q) => [
      ...[...q.answers, ...q.extraAnswers].flatMap((a) => [
        a.canonical,
        ...a.aliases.filter((x) => x.length >= 4),
        a.value ?? '',
      ]),
      ...q.sources.map((s) => s.url),
      q.ranking.methodology,
      q.ranking.metric,
    ]),
  ),
].filter((s) => s.length >= 4)

type Body = Record<string, unknown>
type Res = Awaited<ReturnType<FastifyInstance['inject']>>

describe.skipIf(templateUrl === null)('rounds: actions (Postgres, as t10_app)', () => {
  let dbName: string
  let role: string
  let owner: pg.Client
  let ownerDb: Database
  let appUrl: string
  let now = T0
  const apps: FastifyInstance[] = []

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u
  }

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `actions_${suffix}`
    role = `t10_app_ac_${suffix.slice(0, 12)}`
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(
      `create database ${dbName} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
    )
    await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
    await admin.end()
    const ownerUrl = withDb(dbName)
    owner = new pg.Client({ connectionString: ownerUrl.toString() })
    await owner.connect()
    // Partitions around the test clock, whatever the wall clock says.
    await owner.query('select t10_create_round_action_partitions($1, 4)', [new Date(T0 - WEEK)])
    ownerDb = createDatabase({ url: ownerUrl.toString(), poolMax: 2 })
    await seedRoundContent(ownerDb.db, TODAY, [], SHARED_TITLES)
    ownerUrl.username = role
    ownerUrl.password = 'it-only'
    appUrl = ownerUrl.toString()
  })

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()))
    await owner.query('truncate player cascade')
    now = T0
  })

  afterAll(async () => {
    await ownerDb.pool.end()
    await owner.end()
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(`drop database ${dbName} with (force)`)
    await admin.query(`drop role ${role}`)
    await admin.end()
  })

  async function make(env: Record<string, string> = {}): Promise<FastifyInstance> {
    const app = await buildApp({
      config: loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: appUrl,
        SESSION_TOKEN_PEPPER: PEPPER,
        // The sweeper is driven by the tests through app.rounds.sweep(), never by a timer.
        ROUND_SWEEP_INTERVAL_MS: '0',
        JOB_POLL_INTERVAL_MS: '0',
        ...env,
      }),
      clock: { now: () => now },
      logger: false,
    })
    apps.push(app)
    return app
  }

  const cookies = (token?: string) => (token ? { cookies: { [SESSION_COOKIE]: token } } : {})
  const post = (
    app: FastifyInstance,
    url: string,
    body: Body,
    token?: string,
    key: string = randomUUID(),
  ) =>
    app.inject({
      method: 'POST',
      url,
      headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': key },
      payload: JSON.stringify(body),
      ...cookies(token),
    })
  const act = (app: FastifyInstance, id: string, body: Body, token?: string, key?: string) =>
    post(app, `/api/v1/rounds/${id}/actions`, body, token, key)
  const read = (app: FastifyInstance, id: string, token?: string) =>
    app.inject({ method: 'GET', url: `/api/v1/rounds/${id}`, ...cookies(token) })

  async function guest(app: FastifyInstance): Promise<{ playerId: string; token: string }> {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: JSON_SAME_ORIGIN,
      payload: JSON.stringify({ avatarId: 'default' }),
    })
    expect(res.statusCode).toBe(200)
    const token =
      /^__Host-t10_sid=([A-Za-z0-9_-]{43});/.exec(String(res.headers['set-cookie']))?.[1] ?? ''
    return { playerId: MeResponse.parse(res.json()).playerId, token }
  }

  async function createWaiting(
    app: FastifyInstance,
    token: string,
    body: Body = { mode: 'daily', difficulty: 'easy' },
  ): Promise<RoundView> {
    const res = await post(app, '/api/v1/rounds', body, token)
    expect(res.statusCode).toBe(201)
    return RoundView.parse(res.json())
  }

  /** A round whose clock started with it, so these tests can count from T0. The wait has its own tests (ADR-0052). */
  async function startRound(app: FastifyInstance, token: string, body?: Body): Promise<RoundView> {
    const v = await createWaiting(app, token, body)
    await owner.query('update round set paused_at = null where id = $1', [v.roundId])
    return { ...v, pausedAt: null, restMaxMs: REST_MAX_MS }
  }

  const unlimitedEasy = {
    mode: 'unlimited',
    difficulty: 'easy',
    categories: [MAIN],
    relaxed: false,
  }

  async function count(table: string, where = 'true', params: unknown[] = []): Promise<number> {
    const { rows } = await owner.query<{ n: number }>(
      `select count(*)::int as n from ${table} where ${where}`,
      params,
    )
    return rows[0]?.n ?? -1
  }

  const viewOf = (res: Res) => RoundView.parse(res.json())
  const problemOf = (res: Res) => Problem.parse(res.json())

  /** Allows only the player's own matched canonicals (and strings inside them, such as an alias "Cali"). */
  function expectNoLeak(body: string, view: RoundView | undefined) {
    const own = (view?.slots ?? []).flatMap((s) =>
      s.feedback?.kind === 'ranked' ? [s.feedback.matched] : [],
    )
    for (const s of SECRETS)
      if (!own.some((o) => o.includes(s))) expect(body, `leaked ${s}`).not.toContain(s)
  }

  describe('a full round through the API', () => {
    it('SUBMIT, SKIP, GOTO back, wrong answers and completion; persisted and logged; no leakage', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const id = v.roundId
      const step = async (body: Body, status = 200) => {
        now += 1000
        const res = await act(app, id, body, token)
        expect(res.statusCode, res.body).toBe(status)
        expect(res.headers['cache-control']).toBe('no-store')
        const view = status === 200 ? viewOf(res) : problemOf(res).round
        expectNoLeak(res.body, view)
        return view as RoundView
      }

      let view = await step({ type: 'SUBMIT', position: 0, text: `  ${rank(3)}  ` })
      expect(view.slots[0]).toEqual({
        position: 0,
        status: 'answered',
        skips: 0,
        feedback: { kind: 'ranked', rank: 3, matched: rank(3), points: 3 },
      })
      expect(view).toMatchObject({
        current: 1,
        score: 3,
        status: 'playing',
        serverNow: new Date(now).toISOString(),
      })

      view = await step({ type: 'SKIP', position: 1 })
      expect(view.current).toBe(2)
      expect(view.slots[1]).toMatchObject({ status: 'skipped', skips: 1 })

      view = await step({ type: 'GOTO', position: 2, target: 1 })
      expect(view.current).toBe(1)
      expect(view.slots[2]).toMatchObject({ status: 'skipped', skips: 1 })

      // Answered questions stay locked: GOTO to one is a guarded no-op.
      const before = view
      view = await step({ type: 'GOTO', position: 1, target: 0 })
      expect({ ...view, serverNow: '' }).toEqual({ ...before, serverNow: '' })

      view = await step({ type: 'SUBMIT', position: 1, text: 'definitely not on the list' })
      expect(view.slots[1]?.feedback).toEqual({ kind: 'none', points: 0 })
      // Easy holds a miss for the second guess (ADR-0020); CONTINUE declines it.
      expect(view.current).toBe(1)
      view = await step({ type: 'CONTINUE', position: 1 })
      // nextPending: the frontier (first unanswered) before skipped questions.
      expect(view.current).toBe(3)

      if (alias) {
        view = await step({ type: 'SUBMIT', position: 3, text: alias.text })
        expect(view.slots[3]?.feedback).toMatchObject({ kind: 'ranked', rank: alias.rank })
      } else {
        view = await step({ type: 'SUBMIT', position: 3, text: rank(5) })
      }
      if (extra) {
        view = await step({ type: 'SUBMIT', position: 4, text: extra.canonical })
        expect(view.slots[4]?.feedback).toEqual({ kind: 'extra', rank: extra.rank, points: 0 })
      } else {
        view = await step({ type: 'SUBMIT', position: 4, text: 'nope' })
      }
      view = await step({ type: 'CONTINUE', position: 4 })
      view = await step({ type: 'SUBMIT', position: 5, text: rank(10) })
      expect(view.current).toBe(2)
      view = await step({ type: 'SUBMIT', position: 2, text: rank(1) })
      expect(view).toMatchObject({ status: 'finished', endReason: 'completed' })
      const finishedAt = now

      // A finished round refuses further play with the final view.
      const after = await step({ type: 'SUBMIT', position: view.current, text: rank(2) }, 409)
      expect(after.score).toBe(view.score)

      const { rows } = await owner.query(
        `select status, end_reason, finished_at, score, leaderboard_eligible from round where id = $1`,
        [id],
      )
      expect(rows[0]).toEqual({
        status: 'finished',
        end_reason: 'completed',
        finished_at: new Date(finishedAt),
        score: view.score,
        leaderboard_eligible: true,
      })
      const outcomes = await owner.query<{ outcome: string }>(
        `select outcome from round_action where round_id = $1 order by id`,
        [id],
      )
      expect(outcomes.rows.map((r) => r.outcome)).toEqual([
        'applied',
        'applied',
        'applied',
        'noop',
        'applied',
        'applied',
        'applied',
        'applied',
        'applied',
        'applied',
        'applied',
        'noop',
      ])
      expect(await count('round_answer', `round_id = $1 and status = 'answered'`, [id])).toBe(6)
    })

    it('relaxed rounds are untimed: an answer days later scores, FINISH ends the round', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token, { ...unlimitedEasy, relaxed: true })
      now = T0 + 3 * 86_400_000
      expect(
        viewOf(await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(4) }, token))
          .score,
      ).toBe(4)
      // EXPIRE never applies without a deadline.
      expect(viewOf(await act(app, v.roundId, { type: 'EXPIRE', position: 1 }, token)).status).toBe(
        'playing',
      )
      const done = viewOf(await act(app, v.roundId, { type: 'FINISH' }, token))
      expect(done).toMatchObject({ status: 'finished', endReason: 'ended', score: 4 })
      const { rows } = await owner.query(`select leaderboard_eligible from round where id = $1`, [
        v.roundId,
      ])
      expect(rows[0]?.leaderboard_eligible).toBe(false)
    })
  })

  describe('waiting for the first question (ADR-0052)', () => {
    const deadline = T0 + EASY_MS
    const at = (t: number) => new Date(t).toISOString()

    it('a timed round is created with its clock stopped, a relaxed one is not', async () => {
      const app = await make()
      const { token } = await guest(app)
      expect(await createWaiting(app, token)).toMatchObject({
        startedAt: at(T0),
        pausedAt: at(T0),
        endsAt: at(deadline),
        restMaxMs: START_WAIT_MAX_MS,
      })
      const relaxed = await createWaiting(app, token, { ...unlimitedEasy, relaxed: true })
      expect(relaxed).toMatchObject({ pausedAt: null, endsAt: null })
    })

    it.each([
      [22_000, 22_000],
      [60_000, START_WAIT_MAX_MS],
    ])('questions on screen after %i ms: %i ms are not counted', async (after, credited) => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await createWaiting(app, token)
      now = T0 + after
      const shown = viewOf(await act(app, id, { type: 'CONTINUE', position: 0 }, token))
      expect(shown).toMatchObject({
        current: 0,
        pausedAt: null,
        endsAt: at(deadline + credited),
        restMaxMs: REST_MAX_MS,
      })
      expect(viewOf(await read(app, id, token)).endsAt).toBe(shown.endsAt)
      // Saying so again gives nothing more.
      now += 5000
      const again = viewOf(await act(app, id, { type: 'CONTINUE', position: 0 }, token))
      expect(again.endsAt).toBe(shown.endsAt)
    })

    it('a round never opened is swept only after the longest wait and the grace', async () => {
      const app = await make({ SUBMIT_GRACE_MS: String(GRACE) })
      const { token } = await guest(app)
      const { roundId: id } = await createWaiting(app, token)
      now = deadline + START_WAIT_MAX_MS + GRACE
      expect(await app.rounds.sweep()).toBe(0)
      now += 1
      expect(await app.rounds.sweep()).toBe(1)
      const { rows } = await owner.query(
        `select status, finished_at, paused_ms from round where id = $1`,
        [id],
      )
      expect(rows).toEqual([
        {
          status: 'finished',
          finished_at: new Date(deadline + START_WAIT_MAX_MS),
          paused_ms: START_WAIT_MAX_MS,
        },
      ])
    })
  })

  describe('deadline and grace (ADR-0010 tests 3 and 4)', () => {
    const deadline = T0 + EASY_MS

    it.each([
      ['deadline − 1 ms', -1, 200, 'playing', 3],
      ['exactly at the deadline', 0, 200, 'finished', 3],
      ['deadline + 1 ms', 1, 200, 'finished', 3],
      ['deadline + grace', GRACE, 200, 'finished', 3],
      ['deadline + grace + 1 ms', GRACE + 1, 409, 'abandoned', 0],
    ] as const)('SUBMIT at %s', async (_name, offset, status, roundStatus, score) => {
      const app = await make({ SUBMIT_GRACE_MS: String(GRACE) })
      const { token } = await guest(app)
      const v = await startRound(app, token, unlimitedEasy)
      now = deadline + offset
      const res = await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(3) }, token)
      expect(res.statusCode).toBe(status)
      const view = status === 200 ? viewOf(res) : problemOf(res).round
      if (status === 409) expect(problemOf(res).type).toBe('round_expired')
      expect(view).toMatchObject({ status: roundStatus, score })
      if (roundStatus === 'finished') expect(view?.endReason).toBe('expired')
      const { rows } = await owner.query(
        `select status, finished_at, score from round where id = $1`,
        [v.roundId],
      )
      expect(rows[0]?.status).toBe(roundStatus)
      if (roundStatus === 'finished') expect(rows[0]?.finished_at).toEqual(new Date(deadline))
      const answer = await owner.query(
        `select at_ms from round_answer where round_id = $1 and position = 0`,
        [v.roundId],
      )
      expect(answer.rows[0]?.at_ms).toBe(score ? Math.min(EASY_MS + offset, EASY_MS) : null)
    })

    it('two late SUBMITs within grace: only the first scores', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token, unlimitedEasy)
      now = deadline + 300
      expect(
        viewOf(await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(7) }, token))
          .score,
      ).toBe(7)
      now = deadline + 600
      const second = await act(
        app,
        v.roundId,
        { type: 'SUBMIT', position: 0, text: rank(10) },
        token,
      )
      expect(second.statusCode).toBe(409)
      expect(problemOf(second)).toMatchObject({ type: 'round_expired', round: { score: 7 } })
      expect(
        await count('round_answer', `round_id = $1 and status = 'answered'`, [v.roundId]),
      ).toBe(1)
    })

    it('EXPIRE with the draft in grace scores it; SKIP in grace expires without scoring', async () => {
      const app = await make()
      const { token } = await guest(app)
      const a = await startRound(app, token, unlimitedEasy)
      const b = await startRound(app, token, unlimitedEasy)
      now = deadline + 1500
      const expired = viewOf(
        await act(app, a.roundId, { type: 'EXPIRE', position: 0, draft: rank(2) }, token),
      )
      expect(expired).toMatchObject({ status: 'finished', endReason: 'expired', score: 2 })
      const skipped = await act(app, b.roundId, { type: 'SKIP', position: 0 }, token)
      expect(problemOf(skipped)).toMatchObject({
        type: 'round_expired',
        round: { status: 'finished', score: 0 },
      })
      // EXPIRE on an expired round is 200 with the final view.
      expect(
        viewOf(await act(app, b.roundId, { type: 'EXPIRE', position: 0 }, token)).endReason,
      ).toBe('expired')
    })

    it('lazy expiry on read: within grace still playing; after grace Daily → finished, Unlimited → abandoned', async () => {
      const app = await make()
      const { token } = await guest(app)
      const d = await startRound(app, token)
      const u = await startRound(app, token, unlimitedEasy)
      await act(app, d.roundId, { type: 'SUBMIT', position: 0, text: rank(6) }, token)
      // End the rest after the answer at once (0 ms credited), so the deadline stays T0 + EASY_MS.
      await act(app, d.roundId, { type: 'CONTINUE', position: 1 }, token)
      now = deadline + GRACE
      expect(viewOf(await read(app, d.roundId, token)).status).toBe('playing')
      now = deadline + GRACE + 1
      expect(viewOf(await read(app, d.roundId, token))).toMatchObject({
        status: 'finished',
        endReason: 'expired',
        score: 6,
      })
      expect(viewOf(await read(app, u.roundId, token))).toMatchObject({
        status: 'abandoned',
        endReason: 'expired',
        score: 0,
      })
      const { rows } = await owner.query(
        `select status, finished_at, score from round order by mode`,
      )
      expect(rows.map((r) => [r.status, r.finished_at, r.score])).toEqual([
        ['finished', new Date(deadline), 6],
        ['abandoned', new Date(deadline), 0],
      ])
      // Late actions on the lazily finalised round are refused with its final view.
      const late = await act(app, d.roundId, { type: 'SUBMIT', position: 1, text: rank(1) }, token)
      expect(problemOf(late)).toMatchObject({ type: 'round_expired', round: { score: 6 } })
    })
  })

  describe('idempotency, positions and concurrency (ADR-0010 tests 5 and 6)', () => {
    it('a replayed key returns the identical response once stored, even a week later; another body → 422', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token, { ...unlimitedEasy, relaxed: true })
      const key = randomUUID()
      const body = { type: 'SUBMIT', position: 0, text: rank(5) }
      now += 1000
      const first = await act(app, v.roundId, body, token, key)
      now += 1000
      const again = await act(
        app,
        v.roundId,
        { text: rank(5), position: 0, type: 'SUBMIT' },
        token,
        key,
      )
      expect(again.statusCode).toBe(200)
      expect(again.body).toBe(first.body)
      // The replay lands in the next weekly round_action partition.
      now = T0 + WEEK
      expect((await act(app, v.roundId, body, token, key)).body).toBe(first.body)
      const reused = await act(app, v.roundId, { ...body, text: rank(6) }, token, key)
      expect(reused.statusCode).toBe(422)
      expect(problemOf(reused).type).toBe('idempotency_key_reused')
      expect(await count('round_action', 'round_id = $1', [v.roundId])).toBe(1)
      expect(viewOf(await read(app, v.roundId, token)).score).toBe(5)
    })

    it('a replayed 409 is replayed too', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const key = randomUUID()
      const first = await act(app, v.roundId, { type: 'SKIP', position: 3 }, token, key)
      expect(first.statusCode).toBe(409)
      await act(app, v.roundId, { type: 'SKIP', position: 0 }, token)
      const again = await act(app, v.roundId, { type: 'SKIP', position: 3 }, token, key)
      expect(again.statusCode).toBe(409)
      expect(again.body).toBe(first.body)
    })

    it('stale_position returns the fresh view; the client adopts it and continues', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(1) }, token)
      // A second tab still on question 0.
      const stale = await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(2) }, token)
      expect(stale.statusCode).toBe(409)
      const p = problemOf(stale)
      expect(p).toMatchObject({ type: 'stale_position', round: { current: 1, score: 1 } })
      const ok = await act(
        app,
        v.roundId,
        { type: 'SUBMIT', position: p.round?.current ?? -1, text: rank(2) },
        token,
      )
      expect(viewOf(ok)).toMatchObject({ current: 2, score: 3 })
      const { rows } = await owner.query(
        `select outcome from round_action where round_id = $1 order by id`,
        [v.roundId],
      )
      expect(rows.map((r) => r.outcome)).toEqual(['applied', 'stale', 'applied'])
    })

    it('concurrent SUBMITs on one round serialise: one scores, the rest are stale', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const results = await Promise.all(
        [1, 2, 3, 4, 5, 6].map((r) =>
          act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(r) }, token),
        ),
      )
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409, 409, 409, 409, 409])
      for (const r of results.filter((x) => x.statusCode === 409))
        expect(problemOf(r).type).toBe('stale_position')
      expect(
        await count('round_answer', `round_id = $1 and status = 'answered'`, [v.roundId]),
      ).toBe(1)
      expect(await count('round_action', 'round_id = $1', [v.roundId])).toBe(6)
    })

    it('concurrent retries with one key: identical responses, one action row, scored once', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const key = randomUUID()
      const results = await Promise.all(
        Array.from({ length: 6 }, () =>
          act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(8) }, token, key),
        ),
      )
      expect(new Set(results.map((r) => `${r.statusCode} ${r.body}`)).size).toBe(1)
      expect(await count('round_action', 'round_id = $1', [v.roundId])).toBe(1)
      expect(viewOf(await read(app, v.roundId, token)).score).toBe(8)
    })
  })

  describe('locking, GOTO, FINISH, freezing and client time (ADR-0010 §3)', () => {
    const answerRows = (id: string) =>
      owner
        .query(`select * from round_answer where round_id = $1 order by position`, [id])
        .then((r) => r.rows)
    const roundRow = (id: string) =>
      owner.query(`select * from round where id = $1`, [id]).then((r) => r.rows[0])

    it('parallel SUBMITs on every question: exactly one wins per question and the score is the sum of the winners', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      let expected = 0
      for (let position = 0; position < 6; position++) {
        const results = await Promise.all(
          [1, 4, 7, 10].map((r) =>
            act(app, v.roundId, { type: 'SUBMIT', position, text: rank(r) }, token),
          ),
        )
        const wins = results.filter((x) => x.statusCode === 200)
        // The last answer finishes the round, so a loser there is `round_finished`, otherwise `stale_position`.
        expect(wins, `question ${position}`).toHaveLength(1)
        const losers = results.filter((x) => x.statusCode === 409).map((x) => problemOf(x).type)
        expect(new Set(losers)).toEqual(
          new Set([position === 5 ? 'round_finished' : 'stale_position']),
        )
        const feedback = viewOf(wins[0] as Res).slots[position]?.feedback
        expected += feedback?.kind === 'ranked' ? feedback.points : 0
      }
      const final = viewOf(await read(app, v.roundId, token))
      expect(final).toMatchObject({ status: 'finished', endReason: 'completed', score: expected })
      expect((await roundRow(v.roundId)).score).toBe(expected)
      expect(
        await count('round_answer', `round_id = $1 and status = 'answered'`, [v.roundId]),
      ).toBe(6)
      expect(
        await count('round_action', `round_id = $1 and outcome = 'applied'`, [v.roundId]),
      ).toBe(6)
    })

    it('a replay after the round finished returns the original 200, not a 409, and scores nothing twice', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const key = randomUUID()
      const last = { type: 'SUBMIT', position: 0, text: rank(2) }
      const first = await act(app, v.roundId, last, token, key)
      for (let p = 1; p < 6; p++)
        await act(app, v.roundId, { type: 'SUBMIT', position: p, text: rank(1) }, token)
      const done = viewOf(await read(app, v.roundId, token))
      expect(done.status).toBe('finished')
      const replay = await act(app, v.roundId, last, token, key)
      expect(replay.statusCode).toBe(200)
      expect(replay.body).toBe(first.body)
      expect(viewOf(await read(app, v.roundId, token)).score).toBe(done.score)
      expect(await count('round_action', 'round_id = $1', [v.roundId])).toBe(6)
    })

    it('GOTO only reaches skipped questions; unanswered, answered, current and out-of-range targets change nothing', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(1) }, token)
      await act(app, v.roundId, { type: 'SKIP', position: 1 }, token)
      const frozen = await Promise.all([roundRow(v.roundId), answerRows(v.roundId)])
      for (const target of [0, 2, 5]) {
        const res = await act(app, v.roundId, { type: 'GOTO', position: 2, target }, token)
        expect(res.statusCode, `target ${target}`).toBe(200)
        expect(viewOf(res).current).toBe(2)
      }
      for (const target of [6, -1, 1.5]) {
        expect(
          (await act(app, v.roundId, { type: 'GOTO', position: 2, target }, token)).statusCode,
          `target ${target}`,
        ).toBe(400)
      }
      const [r, a] = await Promise.all([roundRow(v.roundId), answerRows(v.roundId)])
      expect({ ...r, last_action_at: null }).toEqual({ ...frozen[0], last_action_at: null })
      expect(a).toEqual(frozen[1])
      const back = viewOf(
        await act(app, v.roundId, { type: 'GOTO', position: 2, target: 1 }, token),
      )
      expect(back.current).toBe(1)
      const { rows } = await owner.query(
        `select outcome from round_action where round_id = $1 order by id`,
        [v.roundId],
      )
      expect(rows.map((x) => x.outcome)).toEqual([
        'applied',
        'applied',
        'noop',
        'noop',
        'noop',
        'applied',
      ])
    })

    it('FINISH ends a timed round early as "ended", keeps the score, leaves the rest unanswered', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token, unlimitedEasy)
      await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(9) }, token)
      now += 5000
      const done = viewOf(await act(app, v.roundId, { type: 'FINISH' }, token))
      expect(done).toMatchObject({ status: 'finished', endReason: 'ended', score: 9 })
      expect(done.slots.filter((s) => s.status === 'unanswered')).toHaveLength(5)
      const r = await roundRow(v.roundId)
      expect(r).toMatchObject({
        status: 'finished',
        end_reason: 'ended',
        score: 9,
        leaderboard_eligible: true,
      })
      expect(r.finished_at).toEqual(new Date(now))
      const row = await owner.query(
        `select position from round_action where round_id = $1 and type = 'FINISH'`,
        [v.roundId],
      )
      expect(row.rows[0]?.position).toBeNull()
    })

    it.each(['expired', 'ended', 'completed'] as const)(
      'a %s round is frozen: every action is refused and no row changes',
      async (how) => {
        const app = await make()
        const { token } = await guest(app)
        const v = await startRound(app, token, unlimitedEasy)
        if (how === 'completed') {
          for (let p = 0; p < 6; p++)
            await act(app, v.roundId, { type: 'SUBMIT', position: p, text: rank(1) }, token)
        } else if (how === 'ended') {
          await act(app, v.roundId, { type: 'FINISH' }, token)
        } else {
          now = T0 + EASY_MS + 1
          await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(3) }, token)
        }
        const before = await Promise.all([roundRow(v.roundId), answerRows(v.roundId)])
        const view = viewOf(await read(app, v.roundId, token))
        expect(view.status).toBe('finished')
        for (const t of [T0 + EASY_MS + 1, T0 + 10 * EASY_MS]) {
          now = t
          for (const body of [
            { type: 'SUBMIT', position: view.current, text: rank(5) },
            { type: 'SKIP', position: view.current },
            { type: 'GOTO', position: view.current, target: 0 },
            { type: 'FINISH' },
            { type: 'EXPIRE', position: view.current, draft: rank(5) },
          ]) {
            const res = await act(app, v.roundId, body, token)
            // EXPIRE on an expired round is the one idempotent 200.
            const ok = how === 'expired' && body.type === 'EXPIRE'
            expect(res.statusCode, `${how} ${JSON.stringify(body)}`).toBe(ok ? 200 : 409)
            if (!ok)
              expect(problemOf(res).type).toBe(
                how === 'expired' ? 'round_expired' : 'round_finished',
              )
            const got = ok ? viewOf(res) : problemOf(res).round
            expect(got?.score).toBe(view.score)
          }
        }
        const after = await Promise.all([roundRow(v.roundId), answerRows(v.roundId)])
        expect({ ...after[0], last_action_at: null }).toEqual({
          ...before[0],
          last_action_at: null,
        })
        expect(after[1]).toEqual(before[1])
        expect({ ...viewOf(await read(app, v.roundId, token)), serverNow: '' }).toEqual({
          ...view,
          serverNow: '',
        })
      },
    )

    it('a client-claimed time is never accepted: time fields → 400, headers ignored, atMs comes from the server clock', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token, unlimitedEasy)
      for (const extraField of [
        { now: 0 },
        { atMs: 1 },
        { clientTime: T0 + 10 * EASY_MS },
        { sentAt: '2020-01-01T00:00:00Z' },
      ]) {
        const res = await act(
          app,
          v.roundId,
          { type: 'SUBMIT', position: 0, text: rank(1), ...extraField },
          token,
        )
        expect(res.statusCode, JSON.stringify(extraField)).toBe(400)
      }
      expect(await count('round_action', 'round_id = $1', [v.roundId])).toBe(0)
      now = T0 + 7000
      for (const claimed of [
        new Date(T0 - 10 * EASY_MS).toUTCString(),
        new Date(T0 + 10 * EASY_MS).toUTCString(),
      ]) {
        const res = await app.inject({
          method: 'POST',
          url: `/api/v1/rounds/${v.roundId}/actions`,
          headers: {
            ...JSON_SAME_ORIGIN,
            'idempotency-key': randomUUID(),
            date: claimed,
            'x-client-time': claimed,
          },
          payload: JSON.stringify({ type: 'SKIP', position: v.current }),
          ...cookies(token),
        })
        expect(res.statusCode).toBe(200)
        v.current = viewOf(res).current
      }
      const { rows } = await owner.query(
        `select last_skip_at_ms from round_answer where round_id = $1 and status = 'skipped' order by position`,
        [v.roundId],
      )
      expect(rows.map((r) => r.last_skip_at_ms)).toEqual([7000, 7000])
      expect(viewOf(await read(app, v.roundId, token)).status).toBe('playing')
    })

    it('an action past grace leaves an Unlimited round abandoned and a Daily round finished, like lazy expiry on read (ADR-0010 §4)', async () => {
      const app = await make()
      const { token } = await guest(app)
      const u = await startRound(app, token, unlimitedEasy)
      const d = await startRound(app, token)
      now = T0 + EASY_MS + GRACE + 1
      for (const [v, status] of [
        [u, 'abandoned'],
        [d, 'finished'],
      ] as const) {
        const res = await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(3) }, token)
        expect(problemOf(res).type).toBe('round_expired')
        expect((await roundRow(v.roundId)).status).toBe(status)
      }
    })

    it('another player gets 404 on GET too, before and after the round finishes, with no answer text', async () => {
      const app = await make()
      const a = await guest(app)
      const b = await guest(app)
      const v = await startRound(app, a.token)
      for (const finish of [false, true]) {
        if (finish) await act(app, v.roundId, { type: 'FINISH' }, a.token)
        const res = await read(app, v.roundId, b.token)
        expect(res.statusCode).toBe(404)
        expect(problemOf(res).type).toBe('round_not_found')
        expectNoLeak(res.body, undefined)
        expect(res.body).not.toContain(v.questions[0]?.prompt ?? 'x')
      }
    })

    it('raw responses of an unfinished round (every read, action, replay, 409 and stored row) carry no answer text, rankings or aliases', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const bodies: string[] = []
      const key = randomUUID()
      const keep = (res: Res) => {
        bodies.push(res.body)
        return res
      }
      keep(await read(app, v.roundId, token))
      keep(
        await act(
          app,
          v.roundId,
          { type: 'SUBMIT', position: 0, text: alias?.text ?? rank(2) },
          token,
          key,
        ),
      )
      keep(
        await act(
          app,
          v.roundId,
          { type: 'SUBMIT', position: 0, text: alias?.text ?? rank(2) },
          token,
          key,
        ),
      )
      keep(await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: rank(3) }, token))
      keep(
        await act(app, v.roundId, { type: 'SUBMIT', position: 1, text: 'no such answer' }, token),
      )
      keep(
        await act(
          app,
          v.roundId,
          { type: 'SUBMIT', position: 2, text: extra?.canonical ?? 'zzz' },
          token,
        ),
      )
      keep(await act(app, v.roundId, { type: 'SKIP', position: 3 }, token))
      keep(await act(app, v.roundId, { type: 'GOTO', position: 4, target: 3 }, token))
      keep(await act(app, v.roundId, { type: 'EXPIRE', position: 3, draft: rank(1) }, token))
      keep(await act(app, v.roundId, { type: 'SUBMIT', position: 3, text: 'x'.repeat(201) }, token))
      const view = viewOf(keep(await read(app, v.roundId, token)))
      expect(view.status).toBe('playing')
      const stored = await owner.query<{ response: unknown }>(
        `select response from round_action where round_id = $1`,
        [v.roundId],
      )
      for (const r of stored.rows) bodies.push(JSON.stringify(r.response))
      const own = view.slots.flatMap((s) =>
        s.feedback?.kind === 'ranked' ? [s.feedback.matched] : [],
      )
      for (const body of bodies) {
        for (const s of SECRETS)
          if (!own.some((o) => o.includes(s))) expect(body, `leaked ${s}`).not.toContain(s)
        for (const field of [
          'aliases',
          'ranking',
          'methodology',
          'extraAnswers',
          'sources',
          'explanation',
          '"canonical"',
          '"value"',
        ]) {
          expect(body, field).not.toContain(field)
        }
      }
    })
  })

  it('an answer that nearly fits is suggested, not scored, at most twice a question (ADR-0033)', async () => {
    const app = await make()
    const { token } = await guest(app)
    const { roundId: id, suggestion } = await startRound(app, token)
    expect(suggestion).toBeNull()
    // The question asks for US states; #5 is New Mexico.
    const send = async (text: string, suggest = true, key = randomUUID()) => {
      now += 1000
      const body = { type: 'SUBMIT', position: 0, text, ...(suggest && { suggest }) }
      return viewOf(await act(app, id, body, token, key))
    }
    const key = randomUUID()
    const first = await send('mexico new', true, key)
    expect(first.suggestion).toEqual({ kind: 'near', text: 'New Mexico' })
    expect(first).toMatchObject({ current: 0, score: 0, pausedAt: null })
    expect(first.slots[0]).toMatchObject({ status: 'unanswered', feedback: null })
    // A retry gets the same suggestion and doesn't use up another.
    expect((await send('mexico new', true, key)).suggestion).toEqual(first.suggestion)
    // Only the answer to that action carries it.
    expect(viewOf(await read(app, id, token)).suggestion).toBeNull()
    expect((await send('mexico new')).suggestion).toEqual(first.suggestion)
    expect(await count('round_action', `round_id = $1 and outcome = 'suggested'`, [id])).toBe(2)

    const third = await send('mexico new')
    expect(third.suggestion).toBeNull()
    expect(third.slots[0]?.feedback).toEqual({ kind: 'none', points: 0 })
  })

  it('a client that cannot show a suggestion is scored as before', async () => {
    const app = await make()
    const { token } = await guest(app)
    const v = await startRound(app, token)
    const body = { type: 'SUBMIT', position: 0, text: 'mexico new' }
    const after = viewOf(await act(app, v.roundId, body, token))
    expect(after.suggestion).toBeNull()
    expect(after.slots[0]?.feedback).toEqual({ kind: 'none', points: 0 })
  })

  it('a title two answers share counts as the lower one, in play and in the results (ADR-0025)', async () => {
    const app = await make()
    const { token } = await guest(app)
    const v = await startRound(app, token, {
      ...unlimitedEasy,
      difficulty: 'mixed',
      categories: [EMPTY],
    })
    const shared = {
      kind: 'ranked',
      rank: 1,
      matched: 'The Lion King (2019)',
      points: 1,
      shared: true,
    }
    now = T0 + 5000
    const played = viewOf(
      await act(app, v.roundId, { type: 'SUBMIT', position: 0, text: 'the lion king' }, token),
    )
    expect(played.slots[0]?.feedback).toEqual(shared)
    now += 5000
    const named = viewOf(
      await act(app, v.roundId, { type: 'SUBMIT', position: 1, text: 'the lion king 1994' }, token),
    )
    expect(named.slots[1]?.feedback).toEqual({
      kind: 'ranked',
      rank: 8,
      matched: 'The Lion King (1994)',
      points: 8,
    })
    await act(app, v.roundId, { type: 'FINISH' }, token)
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/rounds/${v.roundId}/results`,
      ...cookies(token),
    })
    expect(RoundResults.parse(res.json()).questions[0]?.player.feedback).toEqual(shared)
  })

  describe('ownership, limits and input', () => {
    it('another player, no session or an unknown round → 404; nothing written, no player created', async () => {
      const app = await make()
      const a = await guest(app)
      const b = await guest(app)
      const v = await startRound(app, a.token)
      const body = { type: 'SUBMIT', position: 0, text: rank(1) }
      for (const res of [
        await act(app, v.roundId, body, b.token),
        await act(app, v.roundId, body),
        await act(app, randomUUID(), body, a.token),
      ]) {
        expect(res.statusCode).toBe(404)
        expect(problemOf(res).type).toBe('round_not_found')
        expectNoLeak(res.body, undefined)
      }
      expect(await count('player')).toBe(2)
      expect(await count('round_action')).toBe(0)
      expect(await count('round_answer', `status <> 'unanswered'`)).toBe(0)
    })

    it('an answer over 200 characters → 422 answer_too_long; actions are rate limited per player', async () => {
      const app = await make({ RATE_LIMIT_ROUND_ACTION_PER_MINUTE: '3' })
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const long = await act(
        app,
        v.roundId,
        { type: 'SUBMIT', position: 0, text: 'x'.repeat(201) },
        token,
      )
      expect(long.statusCode).toBe(422)
      expect(problemOf(long).type).toBe('answer_too_long')
      await act(app, v.roundId, { type: 'SKIP', position: 0 }, token)
      await act(app, v.roundId, { type: 'SKIP', position: 1 }, token)
      const limited = await act(app, v.roundId, { type: 'SKIP', position: 2 }, token)
      expect(limited.statusCode).toBe(429)
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
    })

    it('a cross-site action → 403 and writes nothing', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/rounds/${v.roundId}/actions`,
        headers: {
          ...JSON_SAME_ORIGIN,
          'sec-fetch-site': 'cross-site',
          'idempotency-key': randomUUID(),
        },
        payload: JSON.stringify({ type: 'FINISH' }),
        ...cookies(token),
      })
      expect(res.statusCode).toBe(403)
      expect(await count('round_action')).toBe(0)
    })
  })

  describe('property: persisted state equals the pure reducer (ADR-0010, M5d accept)', () => {
    interface Projection {
      status: string
      endReason: string | null
      current: number
      finishedAt: number | null
      endsAt: number | null
      pausedAt: number | null
      pausedMs: number
      slots: unknown[]
    }

    function project(s: RoundState, abandoned: boolean): Projection {
      return {
        status: s.phase === 'playing' ? 'playing' : abandoned ? 'abandoned' : 'finished',
        endReason: s.endReason,
        current: s.current,
        finishedAt: s.finishedAt,
        endsAt: s.endsAt,
        pausedAt: s.pausedAt,
        pausedMs: s.pausedMs,
        slots: s.slots.map((x) => {
          const r = x.record?.result
          return {
            status: x.status,
            skips: x.skips,
            lastSkipAtMs: x.lastSkipAtMs,
            input: x.record?.input ?? null,
            resultKind: r?.kind ?? null,
            matchedRank: r?.kind === 'ranked' || r?.kind === 'extra' ? r.rank : null,
            via: r?.kind === 'ranked' || r?.kind === 'extra' ? r.via : null,
            points: x.record?.points ?? 0,
            atMs: x.record?.atMs ?? null,
          }
        }),
      }
    }

    async function persisted(id: string): Promise<Projection & { score: number | null }> {
      const r = await owner.query(
        `select status, end_reason, current_position, finished_at, ends_at, paused_at, paused_ms, score
         from round where id = $1`,
        [id],
      )
      const a = await owner.query(
        `select status, skips, last_skip_at_ms, input, result_kind, matched_rank, via, points, at_ms from round_answer where round_id = $1 order by position`,
        [id],
      )
      const row = r.rows[0]
      return {
        status: row.status,
        endReason: row.end_reason,
        current: row.current_position,
        finishedAt: row.finished_at ? row.finished_at.getTime() : null,
        endsAt: row.ends_at ? row.ends_at.getTime() : null,
        pausedAt: row.paused_at ? row.paused_at.getTime() : null,
        pausedMs: row.paused_ms,
        score: row.score,
        slots: a.rows.map((x) => ({
          status: x.status,
          skips: x.skips,
          lastSkipAtMs: x.last_skip_at_ms,
          input: x.input,
          resultKind: x.result_kind,
          matchedRank: x.matched_rank,
          via: x.via,
          points: x.points,
          atMs: x.at_ms,
        })),
      }
    }

    it(`${PROPERTY_SEQUENCES} seeded random action sequences`, { timeout: 600_000 }, async () => {
      const app = await make({
        RATE_LIMIT_DEFAULT_PER_MINUTE: '1000000',
        RATE_LIMIT_ROUND_START_PER_MINUTE: '1000000',
        RATE_LIMIT_ROUND_ACTION_PER_MINUTE: '1000000',
      })
      const { token } = await guest(app)
      const byId = new Map(BANK.map((q) => [q.id, q]))
      const texts = [
        rank(1),
        rank(4),
        rank(10),
        alias?.text ?? 'x',
        extra?.canonical ?? 'y',
        'no such answer',
        '',
        '   ',
        rank(4).toUpperCase(),
      ]
      let actions = 0

      for (let seed = 1; seed <= PROPERTY_SEQUENCES; seed++) {
        const rand = mulberry32(seed)
        const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T
        const relaxed = rand() < 0.25
        const difficulty = pick(['mixed', 'easy', 'medium', 'hard'] as const)
        now = T0 + seed * 1000
        const v = await createWaiting(app, token, {
          mode: 'unlimited',
          difficulty,
          categories: [MAIN, OTHER],
          relaxed,
        })
        const questions = v.questions.map((q) => byId.get(q.questionId) as Question)
        let oracle = roundReducer(
          createRound({
            roundId: v.roundId,
            mode: 'unlimited',
            difficulty,
            timing: v.timing,
            durationMs: v.durationMs,
            questions,
          }),
          { type: 'START', now: Date.parse(v.startedAt) },
        )
        // ADR-0052: the server stops a timed round's clock until the first action.
        if (!relaxed) oracle = { ...oracle, pausedAt: oracle.startedAt }
        // ADR-0010 §4: an Unlimited round first finalised past grace is abandoned.
        let abandoned = false
        for (let step = 0; step < 14 && oracle.phase === 'playing'; step++) {
          now += Math.floor(rand() * 16_000)
          const stale = rand() < 0.08
          const position = stale
            ? (oracle.current + 1 + Math.floor(rand() * 5)) % 6
            : oracle.current
          const r = rand()
          const body: Body =
            r < 0.45
              ? { type: 'SUBMIT', position, text: pick(texts) }
              : r < 0.62
                ? { type: 'SKIP', position }
                : r < 0.76
                  ? { type: 'GOTO', position, target: Math.floor(rand() * 6) }
                  : r < 0.86
                    ? rand() < 0.5
                      ? { type: 'RETRY', position }
                      : rand() < 0.5
                        ? { type: 'CONTINUE', position }
                        : { type: 'HELP', position, kind: pick(['time', 'clue', 'reveal']) }
                    : r < 0.94
                      ? { type: 'EXPIRE', position, ...(rand() < 0.5 && { draft: pick(texts) }) }
                      : { type: 'FINISH' }

          // Independent oracle of ADR-0010 §3 and §3a on top of the pure reducer.
          const deadline = deadlineAt(oracle, now)
          const text = String(body.type === 'SUBMIT' ? body.text : (body.draft ?? '')).trim()
          let expected: number
          if (deadline !== null && now > deadline + GRACE) {
            abandoned = true
            oracle = roundReducer(oracle, { type: 'EXPIRE', now: deadline })
            expected = body.type === 'EXPIRE' ? 200 : 409
          } else if (body.type !== 'FINISH' && position !== oracle.current) {
            expected = 409
          } else if (deadline !== null && now > deadline) {
            const scored = (body.type === 'SUBMIT' || body.type === 'EXPIRE') && text !== ''
            // Hard drops a draft but scores a locked-in answer, either way (ADR-0020).
            oracle = roundReducer(
              oracle,
              difficulty === 'hard' && scored && body.type === 'SUBMIT'
                ? { type: 'SUBMIT', text, now: deadline }
                : { type: 'EXPIRE', now: deadline, ...(scored && { draft: text }) },
            )
            expected = scored || body.type === 'EXPIRE' ? 200 : 409
          } else {
            const a: RoundAction =
              body.type === 'SUBMIT'
                ? { type: 'SUBMIT', text: String(body.text), now }
                : body.type === 'GOTO'
                  ? { type: 'GOTO', index: Number(body.target), now }
                  : body.type === 'EXPIRE'
                    ? {
                        type: 'EXPIRE',
                        now,
                        ...(body.draft !== undefined && { draft: String(body.draft) }),
                      }
                    : body.type === 'CONTINUE' || body.type === 'RETRY'
                      ? { type: body.type, now }
                      : body.type === 'HELP'
                        ? { type: 'HELP', kind: body.kind as 'time' | 'clue' | 'reveal', now }
                        : { type: body.type === 'SKIP' ? 'SKIP' : 'FINISH', now }
            oracle = roundReducer(oracle, a)
            expected = 200
          }

          const res = await act(app, v.roundId, body, token)
          actions++
          expect(
            res.statusCode,
            `seed ${seed} step ${step} ${JSON.stringify(body)}: ${res.body}`,
          ).toBe(expected)
          const got = await persisted(v.roundId)
          const { score, ...rest } = got
          expect(rest, `seed ${seed} step ${step}`).toEqual(project(oracle, abandoned))
          if (oracle.phase === 'finished') expect(score).toBe(roundScore(oracle))
          const view = expected === 200 ? viewOf(res) : problemOf(res).round
          expect(view?.score, `seed ${seed} step ${step}`).toBe(roundScore(oracle))
          // The action answers from the rows in its hands; a reload reads them all again.
          const reloaded = RoundView.parse((await read(app, v.roundId, token)).json())
          expect(view, `seed ${seed} step ${step}`).toEqual({
            ...reloaded,
            suggestion: view?.suggestion,
          })
        }
      }
      expect(actions).toBeGreaterThan(PROPERTY_SEQUENCES * 3)
    })
  })

  describe('level rules (ADR-0020)', () => {
    const unlimited = (difficulty: string, relaxed = false) => ({
      mode: 'unlimited',
      difficulty,
      categories: [MAIN],
      relaxed,
    })
    const row = async (id: string) =>
      (
        await owner.query(
          `select status, end_reason, score, help_kind, help_position, duration_ms from round where id = $1`,
          [id],
        )
      ).rows[0]

    it('Medium: one second guess, stored with the round', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await startRound(app, token, { mode: 'daily', difficulty: 'medium' })
      const missed = viewOf(
        await act(app, id, { type: 'SUBMIT', position: 0, text: 'no such answer' }, token),
      )
      expect(missed).toMatchObject({ current: 0, help: null })
      const again = viewOf(await act(app, id, { type: 'RETRY', position: 0 }, token))
      expect(again).toMatchObject({ current: 0, help: { kind: 'retry', position: 0 } })
      expect(again.slots[0]).toMatchObject({ status: 'unanswered', feedback: null })
      const scored = viewOf(
        await act(app, id, { type: 'SUBMIT', position: 0, text: rank(4) }, token),
      )
      expect(scored).toMatchObject({ current: 1, score: 4 })
      // The next miss moves straight on, and there is nothing left to take back.
      const second = viewOf(
        await act(app, id, { type: 'SUBMIT', position: 1, text: 'no such answer' }, token),
      )
      expect(second.current).toBe(2)
      const refused = await act(app, id, { type: 'RETRY', position: 2 }, token)
      expect(viewOf(refused).slots).toEqual(second.slots)
      expect(await row(id)).toMatchObject({ help_kind: 'retry', help_position: 0, score: 4 })
    })

    it('a second guess is a one-off in the database too', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await startRound(app, token, { mode: 'daily', difficulty: 'medium' })
      await act(app, id, { type: 'SUBMIT', position: 0, text: 'no such answer' }, token)
      await act(app, id, { type: 'RETRY', position: 0 }, token)
      await act(app, id, { type: 'SUBMIT', position: 0, text: 'still no such answer' }, token)
      await expect(
        owner.query(
          `update round_answer set status = 'unanswered', input = null, result_kind = null, at_ms = null,
           answered_at = null where round_id = $1 and position = 0`,
          [id],
        ),
      ).rejects.toThrow(/answered and cannot change/)
      await expect(
        owner.query(`update round set help_kind = null, help_position = null where id = $1`, [id]),
      ).rejects.toThrow(/already used its help/)
    })

    it('Easy: every question has one second guess, beside the help', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await startRound(app, token)
      await act(app, id, { type: 'HELP', position: 0, kind: 'time' }, token)
      for (const position of [0, 1]) {
        const wrong = { type: 'SUBMIT', position, text: 'no such answer' }
        expect(viewOf(await act(app, id, wrong, token)).current).toBe(position)
        const again = viewOf(await act(app, id, { type: 'RETRY', position }, token))
        expect(again).toMatchObject({ current: position, help: { kind: 'time' } })
        expect(again.slots[position]).toMatchObject({ status: 'unanswered', retried: true })
        expect(viewOf(await act(app, id, wrong, token)).current).toBe(position + 1)
      }
      const reopen = (set: string) =>
        owner.query(
          `update round_answer set status = 'unanswered', input = null, result_kind = null, at_ms = null,
           answered_at = null${set} where round_id = $1 and position = 1`,
          [id],
        )
      await owner.query('update round set current_position = 1 where id = $1', [id])
      await expect(reopen('')).rejects.toThrow(/answered and cannot change/)
      await expect(reopen(', retried = false')).rejects.toThrow(/used its second guess/)
    })

    it('Easy: extra time moves the deadline by 30 s, once', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await startRound(app, token)
      const help = { type: 'HELP', position: 0, kind: 'time' }
      const longer = viewOf(await act(app, id, help, token))
      expect(longer).toMatchObject({
        durationMs: EASY_MS + 30_000,
        endsAt: new Date(T0 + EASY_MS + 30_000).toISOString(),
      })
      expect(viewOf(await act(app, id, help, token)).endsAt).toBe(longer.endsAt)
      expect(await row(id)).toMatchObject({ help_kind: 'time', duration_ms: EASY_MS + 30_000 })
      now = T0 + EASY_MS + 20_000
      expect(
        viewOf(await act(app, id, { type: 'SUBMIT', position: 0, text: rank(2) }, token)).score,
      ).toBe(2)
    })

    it('Easy: the clue is one letter, and nothing else of the answer leaves the server', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await startRound(app, token)
      const res = await act(app, id, { type: 'HELP', position: 0, kind: 'clue' }, token)
      const view = viewOf(res)
      expect(view.help).toMatchObject({
        kind: 'clue',
        position: 0,
        clue: rank(5)[0]?.toUpperCase(),
      })
      expectNoLeak(res.body, view)
      // Still there after a reload.
      expect(viewOf(await read(app, id, token)).help).toEqual(view.help)
    })

    it.each(['medium', 'hard', 'mixed'])('%s has no extra time or clue', async (level) => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id, endsAt } = await startRound(app, token, unlimited(level))
      for (const kind of ['time', 'clue']) {
        const view = viewOf(await act(app, id, { type: 'HELP', position: 0, kind }, token))
        expect(view).toMatchObject({ help: null, endsAt })
      }
    })

    describe('a revealed answer (ADR-0055)', () => {
      const reveal = { type: 'HELP', position: 0, kind: 'reveal' }
      const columns = async (id: string) =>
        (
          await owner.query(
            `select help_kind, help_position, reveal_position, reveal_rank from round where id = $1`,
            [id],
          )
        ).rows[0]

      it('Medium: one answer leaves the server, it never scores, and the second guess is still there', async () => {
        const app = await make()
        const { token } = await guest(app)
        const started = await startRound(app, token, { mode: 'daily', difficulty: 'medium' })
        const id = started.roundId
        expect(started.reveal).toBeNull()
        const res = await act(app, id, reveal, token)
        const view = viewOf(res)
        const at = view.reveal?.answer?.rank ?? 0
        const shown = view.reveal?.answer?.canonical ?? ''
        expect(at).toBeGreaterThanOrEqual(1)
        expect(at).toBeLessThanOrEqual(5)
        expect(view.reveal).toEqual({ position: 0, answer: { rank: at, canonical: rank(at) } })
        for (const s of SECRETS) if (!shown.includes(s)) expect(res.body).not.toContain(s)
        expect(viewOf(await read(app, id, token)).reveal).toEqual(view.reveal)
        expect(viewOf(await act(app, id, reveal, token)).reveal).toEqual(view.reveal)

        const same = viewOf(await act(app, id, { type: 'SUBMIT', position: 0, text: shown }, token))
        expect(same).toMatchObject({
          current: 0,
          score: 0,
          suggestion: { kind: 'revealed', text: shown },
        })
        expect(same.slots[0]).toMatchObject({ status: 'unanswered', feedback: null })

        await act(app, id, { type: 'SUBMIT', position: 0, text: 'no such answer' }, token)
        const again = viewOf(await act(app, id, { type: 'RETRY', position: 0 }, token))
        expect(again).toMatchObject({
          current: 0,
          help: { kind: 'retry' },
          reveal: { position: 0, answer: { canonical: shown } },
        })
        const text = rank(9)
        const scored = viewOf(await act(app, id, { type: 'SUBMIT', position: 0, text }, token))
        expect(scored).toMatchObject({ current: 1, score: 9 })
        expect(await columns(id)).toEqual({
          help_kind: 'retry',
          help_position: 0,
          reveal_position: 0,
          reveal_rank: at,
        })
      })

      it.each([
        ['time', 'reveal'],
        ['reveal', 'time'],
      ])('Easy: after %s there is no %s', async (first, second) => {
        const app = await make()
        const { token } = await guest(app)
        const { roundId: id } = await startRound(app, token)
        const used = viewOf(await act(app, id, { ...reveal, kind: first }, token))
        const after = viewOf(await act(app, id, { ...reveal, kind: second }, token))
        expect(after).toMatchObject({ help: used.help, reveal: used.reveal, endsAt: used.endsAt })
      })

      it('two taps at once reveal one answer', async () => {
        const app = await make()
        const { token } = await guest(app)
        const { roundId: id } = await startRound(app, token, {
          mode: 'daily',
          difficulty: 'medium',
        })
        const both = await Promise.all([1, 2].map(() => act(app, id, reveal, token)))
        const [a, b] = both.map((res) => viewOf(res).reveal)
        expect(a).toEqual(b)
      })

      it.each(['hard', 'mixed'])('%s has none', async (level) => {
        const app = await make()
        const { token } = await guest(app)
        const { roundId: id } = await startRound(app, token, unlimited(level))
        expect(viewOf(await act(app, id, reveal, token)).reveal).toBeNull()
      })

      it('the database refuses a second one, and one beside Easy’s extra time', async () => {
        const app = await make()
        const { token } = await guest(app)
        const medium = await startRound(app, token, { mode: 'daily', difficulty: 'medium' })
        await act(app, medium.roundId, reveal, token)
        const move = `update round set reveal_position = 1, reveal_rank = 2 where id = $1`
        await expect(owner.query(move, [medium.roundId])).rejects.toThrow(/reveal/)
        const easy = await startRound(app, token)
        await act(app, easy.roundId, { ...reveal, kind: 'time' }, token)
        await expect(owner.query(move, [easy.roundId])).rejects.toThrow(/reveal/)
      })
    })

    it('Hard: a miss sets the score to 0, and the Daily goes on (ADR-0035)', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await startRound(app, token, { mode: 'daily', difficulty: 'hard' })
      await act(app, id, { type: 'SUBMIT', position: 0, text: rank(9) }, token)
      const lost = viewOf(
        await act(app, id, { type: 'SUBMIT', position: 1, text: 'no such answer' }, token),
      )
      expect(lost).toMatchObject({ status: 'playing', endReason: null, current: 2, score: 0 })
      expect(lost.slots[1]?.feedback).toEqual({ kind: 'none', points: 0, lost: 9 })
      // Stored with the answer, so a reload tells the same story.
      const loaded = RoundView.parse(
        (
          await app.inject({ method: 'GET', url: `/api/v1/rounds/${id}`, ...cookies(token) })
        ).json(),
      )
      expect(loaded).toMatchObject({ score: 0, slots: lost.slots })
      await act(app, id, { type: 'SUBMIT', position: 2, text: rank(7) }, token)
      const done = viewOf(await act(app, id, { type: 'FINISH' }, token))
      expect(done).toMatchObject({ status: 'finished', endReason: 'ended', score: 7 })
      expect(await row(id)).toMatchObject({ status: 'finished', end_reason: 'ended', score: 7 })
      const results = RoundResults.parse(
        (
          await app.inject({
            method: 'GET',
            url: `/api/v1/rounds/${id}/results`,
            ...cookies(token),
          })
        ).json(),
      )
      expect(results.score).toBe(7)
      expect(results.questions[1]?.player.feedback).toMatchObject({ lost: 9 })
      const again = await post(app, '/api/v1/rounds', { mode: 'daily', difficulty: 'hard' }, token)
      expect(again.statusCode).toBe(409)
    })

    it('Hard: skipping keeps the points', async () => {
      const app = await make()
      const { token } = await guest(app)
      const { roundId: id } = await startRound(app, token, { mode: 'daily', difficulty: 'hard' })
      await act(app, id, { type: 'SUBMIT', position: 0, text: rank(9) }, token)
      for (let position = 1; position < 5; position++)
        await act(app, id, { type: 'SKIP', position }, token)
      const done = viewOf(await act(app, id, { type: 'FINISH' }, token))
      expect(done).toMatchObject({ endReason: 'ended', score: 9 })
    })
  })

  describe('rest after an answer (ADR-0010 §3a)', () => {
    const deadline = T0 + EASY_MS

    it('SUBMIT starts a rest, CONTINUE credits it (capped), and a replayed CONTINUE is idempotent', async () => {
      const app = await make()
      const { token } = await guest(app)
      const d = await startRound(app, token)
      now = T0 + 10_000
      const answered = viewOf(
        await act(app, d.roundId, { type: 'SUBMIT', position: 0, text: rank(5) }, token),
      )
      expect(answered).toMatchObject({
        pausedAt: new Date(T0 + 10_000).toISOString(),
        restMaxMs: REST_MAX_MS,
        endsAt: new Date(deadline).toISOString(),
      })
      now = T0 + 14_000
      const key = randomUUID()
      const resumed = viewOf(
        await act(app, d.roundId, { type: 'CONTINUE', position: 1 }, token, key),
      )
      expect(resumed).toMatchObject({
        pausedAt: null,
        endsAt: new Date(deadline + 4000).toISOString(),
      })
      now = T0 + 40_000
      const replay = viewOf(
        await act(app, d.roundId, { type: 'CONTINUE', position: 1 }, token, key),
      )
      expect(replay.endsAt).toBe(resumed.endsAt)
      // Not resting: a no-op.
      const again = viewOf(await act(app, d.roundId, { type: 'CONTINUE', position: 1 }, token))
      expect(again.endsAt).toBe(resumed.endsAt)
      // A second answer rests again; a rest past the cap is credited with the cap only.
      await act(app, d.roundId, { type: 'SUBMIT', position: 1, text: rank(2) }, token)
      now = T0 + 100_000
      const capped = viewOf(await act(app, d.roundId, { type: 'SKIP', position: 2 }, token))
      expect(capped).toMatchObject({
        pausedAt: null,
        endsAt: new Date(deadline + 4000 + REST_MAX_MS).toISOString(),
      })
      const { rows } = await owner.query('select paused_ms from round where id = $1', [d.roundId])
      expect(rows).toEqual([{ paused_ms: 4000 + REST_MAX_MS }])
    })

    it('gives back a slow send and a slow reply, and stores them (ADR-0054)', async () => {
      const app = await make()
      const { token } = await guest(app)
      const v = await startRound(app, token)
      const at = (t: number) => new Date(t).toISOString()
      now = T0 + 12_000
      const sent = viewOf(
        await act(
          app,
          v.roundId,
          { type: 'SUBMIT', position: 0, text: rank(3), at: at(T0 + 4000) },
          token,
        ),
      )
      expect(sent.creditsWaits).toBe(true)
      expect(sent.endsAt).toBe(at(T0 + EASY_MS + 8000))
      // The reply takes 6 s to show, then 2 s of reading.
      now = T0 + 20_000
      const next = viewOf(
        await act(app, v.roundId, { type: 'CONTINUE', position: 1, at: at(T0 + 18_000) }, token),
      )
      expect(next.endsAt).toBe(at(T0 + EASY_MS + 16_000))
      const { rows } = await owner.query('select paused_ms from round where id = $1', [v.roundId])
      expect(rows).toEqual([{ paused_ms: 16_000 }])
    })

    it('a round left resting is overdue only after deadline + REST_MAX_MS + grace, and expires with the cap', async () => {
      const app = await make()
      const { token } = await guest(app)
      const d = await startRound(app, token)
      await act(app, d.roundId, { type: 'SUBMIT', position: 0, text: rank(6) }, token)
      now = deadline + REST_MAX_MS + GRACE
      expect(await app.rounds.sweep()).toBe(0)
      expect(viewOf(await read(app, d.roundId, token)).status).toBe('playing')
      now = deadline + REST_MAX_MS + GRACE + 1
      expect(await app.rounds.sweep()).toBe(1)
      const { rows } = await owner.query(
        'select status, end_reason, score, finished_at, ends_at, paused_at, paused_ms from round where id = $1',
        [d.roundId],
      )
      expect(rows).toEqual([
        {
          status: 'finished',
          end_reason: 'expired',
          score: 6,
          finished_at: new Date(deadline + REST_MAX_MS),
          ends_at: new Date(deadline + REST_MAX_MS),
          paused_at: null,
          paused_ms: REST_MAX_MS,
        },
      ])
    })

    it('the CHECKs bound what t10_app may write to the timing columns', async () => {
      const app = await make()
      const { token } = await guest(app)
      const d = await startRound(app, token)
      const asApp = async (sql: string) => {
        await owner.query('begin')
        try {
          await owner.query(`set local role ${role}`)
          await owner.query(sql, [d.roundId])
        } finally {
          await owner.query('rollback')
        }
      }
      await expect(
        asApp(`update round set ends_at = ends_at + interval '1 hour' where id = $1`),
      ).rejects.toThrow(/round_ends_at_check/)
      await expect(
        asApp(
          `update round set paused_ms = 601000, ends_at = ends_at + interval '601 seconds' where id = $1`,
        ),
      ).rejects.toThrow(/round_paused_ms_check/)
      await expect(
        asApp(`update round set paused_at = started_at, status = 'abandoned', end_reason = 'ended',
               finished_at = started_at, score = 0 where id = $1`),
      ).rejects.toThrow(/round_rest_check/)
      // Only the extra time help lengthens a round, once and by 30 s (ADR-0020).
      await expect(asApp(`update round set duration_ms = 1 where id = $1`)).rejects.toThrow(
        /cannot change its duration/,
      )
      await expect(
        asApp(`update round set help_kind = 'time', help_position = 0, duration_ms = duration_ms + 60000,
               ends_at = ends_at + interval '60 seconds' where id = $1`),
      ).rejects.toThrow(/cannot change its duration/)
    })
  })

  describe('sweeper (ADR-0010 §4)', () => {
    const deadline = T0 + EASY_MS

    it('finalises overdue timed rounds once past grace: Daily expired and counted, Unlimited abandoned', async () => {
      const app = await make()
      const { token } = await guest(app)
      const d = await startRound(app, token)
      await startRound(app, token, unlimitedEasy)
      await act(app, d.roundId, { type: 'SUBMIT', position: 0, text: rank(6) }, token)
      // End the rest after the answer at once (0 ms credited), so the deadline stays T0 + EASY_MS.
      await act(app, d.roundId, { type: 'CONTINUE', position: 1 }, token)
      now = deadline + GRACE
      expect(await app.rounds.sweep()).toBe(0)
      now = deadline + GRACE + 1
      expect(await app.rounds.sweep()).toBe(2)
      expect(await app.rounds.sweep()).toBe(0)
      const { rows } = await owner.query(
        'select mode, status, end_reason, score from round order by mode',
      )
      expect(rows).toEqual([
        { mode: 'daily', status: 'finished', end_reason: 'expired', score: 6 },
        { mode: 'unlimited', status: 'abandoned', end_reason: 'expired', score: 0 },
      ])
      expect(viewOf(await read(app, d.roundId, token))).toMatchObject({
        status: 'finished',
        score: 6,
      })
    })

    it('a Daily the sweeper finished cannot be started again: 409 daily_already_played', async () => {
      const app = await make()
      const { token } = await guest(app)
      await startRound(app, token)
      now = deadline + GRACE + 1
      expect(await app.rounds.sweep()).toBe(1)
      const res = await post(app, '/api/v1/rounds', { mode: 'daily', difficulty: 'easy' }, token)
      expect(res.statusCode).toBe(409)
      expect(problemOf(res).type).toBe('daily_already_played')
    })

    it('an idle Relaxed round is abandoned 24 h after its last action; an action restarts that clock', async () => {
      const app = await make()
      const { token } = await guest(app)
      const r = await startRound(app, token, { ...unlimitedEasy, relaxed: true })
      now = T0 + 3_600_000
      await act(app, r.roundId, { type: 'SUBMIT', position: 0, text: rank(2) }, token)
      now = T0 + 25 * 3_600_000 - 1
      expect(await app.rounds.sweep()).toBe(0)
      now = T0 + 25 * 3_600_000
      expect(await app.rounds.sweep()).toBe(1)
      const { rows } = await owner.query('select status, end_reason, score from round')
      expect(rows).toEqual([{ status: 'abandoned', end_reason: 'ended', score: 2 }])
    })

    it('concurrent sweeps finalise each overdue round exactly once', async () => {
      const app = await make()
      const { token } = await guest(app)
      for (let i = 0; i < 3; i++) await startRound(app, token, unlimitedEasy)
      now = deadline + GRACE + 1
      const counts = await Promise.all([app.rounds.sweep(), app.rounds.sweep(), app.rounds.sweep()])
      expect(counts.reduce((sum, n) => sum + n, 0)).toBe(3)
      expect(await count('round', "status = 'abandoned' and end_reason = 'expired'")).toBe(3)
    })
  })

  describe('GET /api/v1/rounds/:id/results (ADR-0010 §8)', () => {
    const deadline = T0 + EASY_MS
    const results = (app: FastifyInstance, id: string, token?: string) =>
      app.inject({ method: 'GET', url: `/api/v1/rounds/${id}/results`, ...cookies(token) })

    it('409 round_not_finished while the round plays; 404 for another player and without a session', async () => {
      const app = await make()
      const { token } = await guest(app)
      const other = await guest(app)
      const d = await startRound(app, token)
      const playing = await results(app, d.roundId, token)
      expect(playing.statusCode).toBe(409)
      expect(problemOf(playing).type).toBe('round_not_finished')
      expect((await results(app, d.roundId, other.token)).statusCode).toBe(404)
      expect((await results(app, d.roundId)).statusCode).toBe(404)
    })

    it('a finished round reveals the key (ranking, every answer, sources) beside the player’s own answers', async () => {
      const app = await make()
      const { token } = await guest(app)
      const d = await startRound(app, token)
      await act(app, d.roundId, { type: 'SUBMIT', position: 0, text: rank(3) }, token)
      await act(app, d.roundId, { type: 'SKIP', position: 1 }, token)
      await act(app, d.roundId, { type: 'FINISH' }, token)
      const res = await results(app, d.roundId, token)
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      const body = RoundResults.parse(res.json())
      expect(body).toMatchObject({
        mode: 'daily',
        difficulty: 'easy',
        timing: 'timed',
        endReason: 'ended',
        score: 3,
        durationMs: EASY_MS,
        startedAt: d.startedAt,
        pausedMs: expect.any(Number) as number,
      })
      expect(body.questions).toHaveLength(6)
      const [first, second, third] = body.questions
      expect(first?.answers.map((a) => a.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
      expect(first?.answers.find((a) => a.rank === 3)?.canonical).toBe(rank(3))
      expect(first?.ranking.methodology).toBeTruthy()
      expect(first?.sources.length).toBeGreaterThan(0)
      expect(first?.player).toEqual({
        status: 'answered',
        input: rank(3),
        points: 3,
        feedback: { kind: 'ranked', rank: 3, matched: rank(3), points: 3 },
      })
      expect(second?.player).toEqual({ status: 'skipped', input: null, points: 0, feedback: null })
      expect(third?.player.status).toBe('unanswered')
    })

    it('an overdue round is finalised by the read: its reveal is ready once the grace window has passed', async () => {
      const app = await make()
      const { token } = await guest(app)
      const d = await startRound(app, token)
      await act(app, d.roundId, { type: 'SUBMIT', position: 0, text: rank(4) }, token)
      await act(app, d.roundId, { type: 'CONTINUE', position: 1 }, token)
      now = deadline + GRACE + 1
      const res = await results(app, d.roundId, token)
      expect(res.statusCode).toBe(200)
      expect(RoundResults.parse(res.json())).toMatchObject({ endReason: 'expired', score: 4 })
    })

    it('an abandoned Unlimited round has no reveal: 404', async () => {
      const app = await make()
      const { token } = await guest(app)
      const u = await startRound(app, token, unlimitedEasy)
      now = deadline + GRACE + 1
      expect(await app.rounds.sweep()).toBe(1)
      expect((await results(app, u.roundId, token)).statusCode).toBe(404)
    })
  })
})

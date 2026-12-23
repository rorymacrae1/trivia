import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { MeResponse, PlayerExport, Problem, RoundView } from '@t10/contracts'
import { durationFor, type Difficulty } from '@t10/domain'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { PLAYER_DATA } from '../../src/playerData'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { BANK, EMPTY, MAIN, OTHER, dailyRefs as refs, seedRoundContent, template } from './fixtures'

const templateUrl = inject('databaseUrl')

const TODAY = '2026-12-09'
// 10:00 UTC on TODAY is 10:00 in London (GMT).
const T0 = Date.parse(`${TODAY}T10:00:00Z`)
const DAY = 86_400_000
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const ROUND_TABLES = ['round', 'round_question', 'round_answer', 'round_action', 'daily_attempt']

/** Strings only the answer key, rankings or provenance contain: none may appear in a pre-finish response. */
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
const daily = (difficulty: Difficulty = 'easy'): Body => ({ mode: 'daily', difficulty })
const unlimited = (over: Body = {}): Body => ({
  mode: 'unlimited',
  difficulty: 'mixed',
  categories: [MAIN],
  relaxed: false,
  ...over,
})

describe.skipIf(templateUrl === null)('rounds: start and read (Postgres, as t10_app)', () => {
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
    dbName = `rounds_${suffix}`
    role = `t10_app_rd_${suffix.slice(0, 12)}`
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
    ownerDb = createDatabase({ url: ownerUrl.toString(), poolMax: 2 })
    await seedRoundContent(ownerDb.db, TODAY)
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
  const start = (app: FastifyInstance, body: Body, token?: string, key: string = randomUUID()) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/rounds',
      headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': key },
      payload: JSON.stringify(body),
      ...cookies(token),
    })
  const read = (app: FastifyInstance, id: string, token?: string) =>
    app.inject({ method: 'GET', url: `/api/v1/rounds/${id}`, ...cookies(token) })

  function tokenOf(res: { headers: Record<string, unknown> }): string {
    const match = /^__Host-t10_sid=([A-Za-z0-9_-]{43});/.exec(String(res.headers['set-cookie']))
    expect(match).not.toBeNull()
    return match?.[1] ?? ''
  }

  async function guest(app: FastifyInstance): Promise<{ playerId: string; token: string }> {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: JSON_SAME_ORIGIN,
      payload: JSON.stringify({ avatarId: 'default' }),
    })
    expect(res.statusCode).toBe(200)
    return { playerId: MeResponse.parse(res.json()).playerId, token: tokenOf(res) }
  }

  async function count(table: string, where = 'true', params: unknown[] = []): Promise<number> {
    const { rows } = await owner.query<{ n: number }>(
      `select count(*)::int as n from ${table} where ${where}`,
      params,
    )
    return rows[0]?.n ?? -1
  }

  function expectNoLeak(body: string) {
    for (const s of SECRETS) expect(body, `leaked ${s}`).not.toContain(s)
  }

  describe('POST /api/v1/rounds: Unlimited', () => {
    it('starts a timed round for a new guest: 201, one player, six prompts, no answers', async () => {
      const app = await make()
      const res = await start(app, unlimited({ difficulty: 'easy' }))
      expect(res.statusCode).toBe(201)
      expect(res.headers['cache-control']).toBe('no-store')
      tokenOf(res)
      const view = RoundView.parse(res.json())
      expect(view).toMatchObject({
        mode: 'unlimited',
        dateKey: null,
        difficulty: 'easy',
        timing: 'timed',
        durationMs: durationFor('easy'),
        startedAt: new Date(T0).toISOString(),
        endsAt: new Date(T0 + durationFor('easy')).toISOString(),
        serverNow: new Date(T0).toISOString(),
        status: 'playing',
        endReason: null,
        current: 0,
        score: 0,
      })
      expect(view.questions.map((q) => q.position)).toEqual([0, 1, 2, 3, 4, 5])
      expect(new Set(view.questions.map((q) => q.questionId)).size).toBe(6)
      for (const q of view.questions) {
        expect(q).toMatchObject({
          categoryId: MAIN,
          prompt: `Prompt for ${q.questionId}?`,
          rankHint: template.rankHint,
        })
        // Any MAIN question: the difficulty is only the clock (ADR-0018).
        expect(q.questionId).toMatch(/^round-(easy|medium|hard)-/)
      }
      expect(view.slots).toEqual(
        [0, 1, 2, 3, 4, 5].map((position) => ({
          position,
          status: 'unanswered',
          skips: 0,
          feedback: null,
        })),
      )
      expectNoLeak(res.body)
      expect(await count('player')).toBe(1)
      expect(await count('round_question', 'round_id = $1', [view.roundId])).toBe(6)
      expect(await count('round_answer', 'round_id = $1', [view.roundId])).toBe(6)
      expect(await count('daily_attempt')).toBe(0)
    })

    it('relaxed has no deadline; categories filter the pool', async () => {
      const app = await make()
      const res = await start(
        app,
        unlimited({ difficulty: 'easy', categories: [OTHER], relaxed: true }),
      )
      expect(res.statusCode).toBe(201)
      const view = RoundView.parse(res.json())
      expect(view).toMatchObject({ timing: 'relaxed', durationMs: null, endsAt: null })
      expect(view.questions.every((q) => q.categoryId === OTHER)).toBe(true)
    })

    it('mixed draws across difficulties and avoids the player’s recent questions', async () => {
      const app = await make()
      const first = await start(app, unlimited())
      const token = tokenOf(first)
      const seen = RoundView.parse(first.json()).questions.map((q) => q.questionId)
      for (let i = 0; i < 2; i++) {
        const res = await start(app, unlimited(), token)
        expect(res.statusCode).toBe(201)
        seen.push(...RoundView.parse(res.json()).questions.map((q) => q.questionId))
      }
      // 18 MAIN questions, three rounds: no repeats until the pool is exhausted.
      expect(new Set(seen).size).toBe(18)
    })

    it('a missed question comes back after 3 days, once per round (ADR-0027)', async () => {
      const app = await make()
      // Answers are logged in weekly round_action partitions (ADR-0015), as the actions tests set up.
      await owner.query('select t10_create_round_action_partitions($1, 4)', [
        new Date(T0 - 7 * 86_400_000),
      ])
      const first = await start(app, unlimited())
      const token = tokenOf(first)
      const view = RoundView.parse(first.json())
      const missed = view.questions[0]?.questionId ?? ''
      const act = (body: Body) =>
        app.inject({
          method: 'POST',
          url: `/api/v1/rounds/${view.roundId}/actions`,
          headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': randomUUID() },
          payload: JSON.stringify(body),
          ...cookies(token),
        })
      expect(
        (await act({ type: 'SUBMIT', position: 0, text: 'not an answer at all' })).statusCode,
      ).toBe(200)
      expect((await act({ type: 'FINISH' })).statusCode).toBe(200)
      const idsOf = async () => {
        const res = await start(app, unlimited(), token)
        expect(res.statusCode).toBe(201)
        return RoundView.parse(res.json()).questions.map((q) => q.questionId)
      }
      // Two days on it is still resting, and the 12 fresh questions come first.
      now = T0 + 2 * 86_400_000
      expect(await idsOf()).not.toContain(missed)
      // Three days on, it is back in the next round, though it was seen recently.
      now = T0 + 3 * 86_400_000
      const back = await idsOf()
      expect(back).toContain(missed)
      expect(new Set(back).size).toBe(6)
    })

    it('a pool smaller than a round → 422 not_enough_questions, no guest created', async () => {
      const app = await make()
      const res = await start(app, unlimited({ difficulty: 'hard', categories: [EMPTY] }))
      expect(res.statusCode).toBe(422)
      expect(Problem.parse(res.json()).type).toBe('not_enough_questions')
      expect(res.headers['set-cookie']).toBeUndefined()
      expect(await count('player')).toBe(0)
    })

    it('the same Idempotency-Key replays the round (200); with another body → 422', async () => {
      const app = await make()
      const key = randomUUID()
      const first = await start(app, unlimited(), undefined, key)
      const token = tokenOf(first)
      const id = RoundView.parse(first.json()).roundId
      // Categories are normalised, so a reordered duplicate is the same request.
      const again = await start(app, unlimited({ categories: [MAIN, MAIN] }), token, key)
      expect(again.statusCode).toBe(200)
      expect(RoundView.parse(again.json()).roundId).toBe(id)
      const other = await start(app, unlimited({ relaxed: true }), token, key)
      expect(other.statusCode).toBe(422)
      expect(Problem.parse(other.json()).type).toBe('idempotency_key_reused')
      expect(await count('round')).toBe(1)
    })

    it('concurrent retries with one Idempotency-Key create one round', async () => {
      const app = await make()
      const { token } = await guest(app)
      const key = randomUUID()
      const results = await Promise.all(
        Array.from({ length: 6 }, () => start(app, unlimited(), token, key)),
      )
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 200, 200, 200, 200, 201])
      expect(new Set(results.map((r) => RoundView.parse(r.json()).roundId)).size).toBe(1)
      expect(await count('round')).toBe(1)
    })
  })

  describe('POST /api/v1/rounds: Daily', () => {
    it('starts the pinned Daily for the server’s London date, in schedule order', async () => {
      const app = await make()
      const res = await start(app, daily('medium'))
      expect(res.statusCode).toBe(201)
      const view = RoundView.parse(res.json())
      expect(view).toMatchObject({
        mode: 'daily',
        dateKey: TODAY,
        difficulty: 'medium',
        timing: 'timed',
        durationMs: durationFor('medium'),
      })
      expect(view.questions.map((q) => q.questionId)).toEqual(refs('medium').map((r) => r.id))
      expectNoLeak(res.body)
      expect(
        await count('daily_attempt', 'round_id = $1 and daily_date = $2', [view.roundId, TODAY]),
      ).toBe(1)
    })

    it('a second start resumes the unfinished round (200), whatever the key', async () => {
      const app = await make()
      const first = await start(app, daily())
      const token = tokenOf(first)
      const id = RoundView.parse(first.json()).roundId
      now = T0 + 5_000
      const again = await start(app, daily(), token)
      expect(again.statusCode).toBe(200)
      const view = RoundView.parse(again.json())
      expect(view.roundId).toBe(id)
      expect(view.serverNow).toBe(new Date(now).toISOString())
      expect(view.startedAt).toBe(new Date(T0).toISOString())
      // Another difficulty is a separate attempt.
      expect((await start(app, daily('hard'), token)).statusCode).toBe(201)
      expect(await count('round')).toBe(2)
    })

    it('a finished Daily → 409 daily_already_played with its roundId', async () => {
      const app = await make()
      const first = await start(app, daily())
      const token = tokenOf(first)
      const id = RoundView.parse(first.json()).roundId
      await owner.query(
        `update round set status = 'finished', end_reason = 'completed', finished_at = $2, score = 0 where id = $1`,
        [id, new Date(T0 + 60_000)],
      )
      const res = await start(app, daily(), token)
      expect(res.statusCode).toBe(409)
      expect(Problem.parse(res.json())).toMatchObject({ type: 'daily_already_played', roundId: id })
      expect(await count('round')).toBe(1)
    })

    it('one attempt per difficulty is enforced by the database', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const id = RoundView.parse((await start(app, daily(), token)).json()).roundId
      await expect(
        owner.query(
          `insert into daily_attempt (player_id, daily_date, difficulty, round_id, claimed_at) values ($1, $2, 'easy', $3, now())`,
          [playerId, TODAY, id],
        ),
      ).rejects.toThrow(/duplicate key/)
    })

    it('concurrent starts with different keys create one round', async () => {
      const app = await make()
      const { token } = await guest(app)
      const results = await Promise.all(Array.from({ length: 6 }, () => start(app, daily(), token)))
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 200, 200, 200, 200, 201])
      expect(new Set(results.map((r) => RoundView.parse(r.json()).roundId)).size).toBe(1)
      expect(await count('round')).toBe(1)
      expect(await count('daily_attempt')).toBe(1)
    })

    it('an unscheduled date → 409 daily_not_published, no guest created', async () => {
      const app = await make()
      now = T0 + DAY
      const res = await start(app, daily())
      expect(res.statusCode).toBe(409)
      expect(Problem.parse(res.json()).type).toBe('daily_not_published')
      expect(res.headers['set-cookie']).toBeUndefined()
      expect(await count('player')).toBe(0)
    })

    it('a retry after London midnight still replays the original round', async () => {
      const app = await make()
      const key = randomUUID()
      const first = await start(app, daily(), undefined, key)
      const token = tokenOf(first)
      now = T0 + DAY
      const again = await start(app, daily(), token, key)
      expect(again.statusCode).toBe(200)
      expect(RoundView.parse(again.json())).toMatchObject({
        roundId: RoundView.parse(first.json()).roundId,
        dateKey: TODAY,
      })
    })
  })

  describe('limits and CSRF', () => {
    it('round starts are rate limited per player → 429 with Retry-After', async () => {
      const app = await make({ RATE_LIMIT_ROUND_START_PER_MINUTE: '2' })
      const a = await guest(app)
      const b = await guest(app)
      expect((await start(app, unlimited(), a.token)).statusCode).toBe(201)
      expect((await start(app, unlimited(), a.token)).statusCode).toBe(201)
      const limited = await start(app, unlimited(), a.token)
      expect(limited.statusCode).toBe(429)
      expect(Problem.parse(limited.json()).type).toBe('rate_limited')
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
      expect((await start(app, unlimited(), b.token)).statusCode).toBe(201)
      expect(await count('round')).toBe(3)
    })

    it('a cross-site start → 403 and writes nothing', async () => {
      const app = await make()
      const { token } = await guest(app)
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/rounds',
        headers: {
          ...JSON_SAME_ORIGIN,
          'sec-fetch-site': 'cross-site',
          'idempotency-key': randomUUID(),
        },
        payload: JSON.stringify(daily()),
        ...cookies(token),
      })
      expect(res.statusCode).toBe(403)
      expect(await count('round')).toBe(0)
    })
  })

  describe('GET /api/v1/rounds/:id', () => {
    it('the owner reads the round: same view, current serverNow, no leakage', async () => {
      const app = await make()
      const started = await start(app, daily('hard'))
      const token = tokenOf(started)
      const view = RoundView.parse(started.json())
      now = T0 + 12_345
      const res = await read(app, view.roundId, token)
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(RoundView.parse(res.json())).toEqual({
        ...view,
        serverNow: new Date(now).toISOString(),
      })
      expectNoLeak(res.body)
    })

    it('shows only the player’s own matched answer once answered', async () => {
      const app = await make()
      const started = await start(app, daily())
      const token = tokenOf(started)
      const view = RoundView.parse(started.json())
      const q = BANK.find((x) => x.id === view.questions[0]?.questionId)
      const rank2 = q?.answers.find((a) => a.rank === 2)
      expect(rank2).toBeDefined()
      // Written as the engine will in part 2: the slot records the matched rank only.
      await owner.query(
        `update round_answer set status = 'answered', input = $2, result_kind = 'ranked', matched_rank = 2, via = 'exact', points = 2, at_ms = 1000, answered_at = $3
         where round_id = $1 and position = 0`,
        [view.roundId, rank2?.canonical, new Date(T0 + 1000)],
      )
      const res = await read(app, view.roundId, token)
      const after = RoundView.parse(res.json())
      expect(after.slots[0]?.feedback).toEqual({
        kind: 'ranked',
        rank: 2,
        matched: rank2?.canonical,
        points: 2,
      })
      expect(after.score).toBe(2)
      for (const s of SECRETS.filter((x) => x !== rank2?.canonical))
        expect(res.body, `leaked ${s}`).not.toContain(s)
    })

    it('another player, no session or an unknown id → 404, and a read never creates a player', async () => {
      const app = await make()
      const started = await start(app, unlimited())
      const id = RoundView.parse(started.json()).roundId
      const other = await guest(app)
      for (const res of [
        await read(app, id, other.token),
        await read(app, id),
        await read(app, randomUUID(), tokenOf(started)),
      ]) {
        expect(res.statusCode).toBe(404)
        expect(Problem.parse(res.json()).type).toBe('round_not_found')
        expectNoLeak(res.body)
      }
      expect(await count('player')).toBe(2)
    })
  })

  describe('player data (ADR-0009 §7)', () => {
    it('export contains every round row; delete removes them all and leaves others alone', async () => {
      const app = await make()
      const daily1 = await start(app, daily())
      const me = { token: tokenOf(daily1), id: RoundView.parse(daily1.json()).roundId }
      expect((await start(app, unlimited(), me.token)).statusCode).toBe(201)
      const otherRes = await start(app, daily())
      const other = { token: tokenOf(otherRes), id: RoundView.parse(otherRes.json()).roundId }
      // round_action is written by part 2; a row proves the registry and cascade already cover it.
      for (const roundId of [me.id, other.id]) {
        await owner.query(
          `insert into round_action (round_id, idempotency_key, type, position, request_hash, received_at, outcome)
           values ($1, $2, 'SKIP', 0, decode(repeat('ab', 32), 'hex'), now(), 'applied')`,
          [roundId, randomUUID()],
        )
      }

      const exported = await app.inject({
        method: 'GET',
        url: '/api/v1/me/export',
        ...cookies(me.token),
      })
      expect(exported.statusCode).toBe(200)
      const body = PlayerExport.parse(exported.json())
      expect(Object.keys(body.tables).sort()).toEqual(PLAYER_DATA.map((t) => t.name).sort())
      expect(body.tables.round?.map((r) => r.id)).toContain(me.id)
      expect(body.tables.round).toHaveLength(2)
      expect(body.tables.round_question).toHaveLength(12)
      expect(body.tables.round_answer).toHaveLength(12)
      expect(body.tables.round_action).toHaveLength(1)
      expect(body.tables.daily_attempt).toHaveLength(1)
      expect(exported.body).not.toContain(other.id)

      const counts = async () => {
        const out: Record<string, number> = {}
        for (const t of ROUND_TABLES) out[t] = await count(t)
        return out
      }
      expect(await counts()).toEqual({
        round: 3,
        round_question: 18,
        round_answer: 18,
        round_action: 2,
        daily_attempt: 2,
      })
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/api/v1/me',
            headers: { 'sec-fetch-site': 'same-origin' },
            ...cookies(me.token),
          })
        ).statusCode,
      ).toBe(204)
      expect(await counts()).toEqual({
        round: 1,
        round_question: 6,
        round_answer: 6,
        round_action: 1,
        daily_attempt: 1,
      })
      expect((await read(app, other.id, other.token)).statusCode).toBe(200)
    })
  })

  describe('least privilege (t10_app)', () => {
    async function asApp(sql: string, params: unknown[] = []) {
      await owner.query('begin')
      try {
        await owner.query(`set local role ${role}`)
        await owner.query(sql, params)
      } finally {
        await owner.query('rollback')
      }
    }

    it.each([
      ['delete from round', /permission denied/],
      ['delete from daily_attempt', /permission denied/],
      ['truncate round cascade', /permission denied/],
      ['update round set player_id = gen_random_uuid()', /permission denied/],
      // ends_at is writable since ADR-0010 §3a; its CHECKs are tested in roundActions.test.ts.
      ['update round set started_at = now()', /permission denied/],
      ['update round_question set question_id = question_id', /permission denied/],
      ['update daily_attempt set round_id = round_id', /permission denied/],
      ['drop table round_action', /must be owner|permission denied/],
      ['select t10_drop_round_action_partitions(now())', /permission denied/],
      ['select t10_create_round_action_partitions(now(), 61)', /between 1 and 60/],
    ])('%s → refused', async (sql, error) => {
      await expect(asApp(sql)).rejects.toThrow(error)
    })

    it('may create (never drop) round_action partitions: the ADR-0015 weekly job runs as t10_app', async () => {
      await expect(
        asApp('select t10_create_round_action_partitions(now(), 1)'),
      ).resolves.toBeUndefined()
    })

    it('an answered slot cannot change, even for the owner', async () => {
      const app = await make()
      const view = RoundView.parse((await start(app, daily())).json())
      await owner.query(
        `update round_answer set status = 'answered', input = 'x', result_kind = 'none', at_ms = 1 where round_id = $1 and position = 0`,
        [view.roundId],
      )
      await expect(
        owner.query(`update round_answer set points = 5 where round_id = $1 and position = 0`, [
          view.roundId,
        ]),
      ).rejects.toThrow(/answered and cannot change/)
    })
  })
})

import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import {
  HistoryPage,
  ImportResponse,
  MeResponse,
  PlayerStats,
  Problem,
  RoundResults,
  RoundView,
  type ImportRoundResult,
} from '@t10/contracts'
import {
  computeStats,
  createRound,
  roundReducer,
  toRoundResult,
  type Difficulty,
  type Question,
  type RoundResult,
} from '@t10/domain'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { BANK, MAIN, OTHER, seedRoundContent, template } from './fixtures'

const templateUrl = inject('databaseUrl')

const TODAY = '2026-12-09'
const T0 = Date.parse(`${TODAY}T10:00:00Z`)
const DAY = 86_400_000
const WEEK = 7 * DAY
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }

const rank = (n: number) => template.answers.find((a) => a.rank === n)?.canonical ?? ''
const byId = new Map(BANK.map((q) => [q.id, q]))
const ids = (category: string, difficulty: Difficulty) =>
  BANK.filter((q) => q.categoryId === category && q.difficulty === difficulty).map((q) => q.id)
const categoryOf = (id: string) => byId.get(id)?.categoryId

type Step = { at: number } & (
  | { type: 'SUBMIT'; text: string }
  | { type: 'GOTO'; index: number }
  | { type: 'SKIP' | 'CONTINUE' | 'FINISH' }
)

/** The pure reducer's result for a round played with `steps` (ms after `startedAt`): the oracle. */
function oracle(o: {
  mode: 'daily' | 'catchup' | 'unlimited'
  dateKey?: string
  difficulty: Difficulty | 'mixed'
  timing: 'timed' | 'relaxed'
  questionIds: string[]
  startedAt: number
  steps: Step[]
  roundId?: string
}): RoundResult {
  let s = createRound({
    roundId: o.roundId ?? `local-${randomUUID()}`,
    mode: o.mode,
    ...(o.dateKey !== undefined && { dateKey: o.dateKey }),
    difficulty: o.difficulty,
    timing: o.timing,
    questions: o.questionIds.map((id) => byId.get(id) as Question),
  })
  s = roundReducer(s, { type: 'START', now: o.startedAt })
  for (const step of o.steps) {
    const now = o.startedAt + step.at
    s = roundReducer(s, { ...step, now })
  }
  const result = toRoundResult(s)
  if (!result) throw new Error('oracle round did not finish')
  return result
}

/** A prototype result that claims a perfect score: the server must re-score it. */
const inflated = (r: RoundResult): RoundResult => ({
  ...r,
  score: 60,
  records: r.records.map((rec) => ({ ...rec, points: 10 })),
})

const emptyRound = (startedAt: number, roundId = `local-${startedAt}`) =>
  oracle({
    mode: 'unlimited',
    difficulty: 'easy',
    timing: 'relaxed',
    questionIds: ids(OTHER, 'easy'),
    startedAt,
    steps: [{ type: 'FINISH', at: 30_000 }],
    roundId,
  })

describe.skipIf(templateUrl === null)('history, stats and import (Postgres, as t10_app)', () => {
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
    dbName = `history_${suffix}`
    role = `t10_app_hi_${suffix.slice(0, 12)}`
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
    await owner.query('select t10_create_round_action_partitions($1, 3)', [new Date(T0 - WEEK)])
    ownerDb = createDatabase({ url: ownerUrl.toString(), poolMax: 2 })
    await seedRoundContent(ownerDb.db, TODAY)
    ownerUrl.username = role
    ownerUrl.password = 'it-only'
    appUrl = ownerUrl.toString()
  })

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()))
    await owner.query('truncate player cascade')
    await owner.query('truncate job, job_schedule')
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

  async function make(): Promise<FastifyInstance> {
    const app = await buildApp({
      config: loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: appUrl,
        SESSION_TOKEN_PEPPER: PEPPER,
        ROUND_SWEEP_INTERVAL_MS: '0',
        JOB_POLL_INTERVAL_MS: '0',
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
    body: unknown,
    token?: string,
    headers: Record<string, string> = JSON_SAME_ORIGIN,
  ) =>
    app.inject({
      method: 'POST',
      url,
      headers: { ...headers, 'idempotency-key': randomUUID() },
      payload: typeof body === 'string' ? body : JSON.stringify(body),
      ...cookies(token),
    })
  const get = (app: FastifyInstance, url: string, token?: string) =>
    app.inject({ method: 'GET', url, ...cookies(token) })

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

  async function importResults(
    app: FastifyInstance,
    token: string,
    results: readonly (RoundResult | ImportRoundResult)[],
  ): Promise<ImportResponse> {
    const res = await post(app, '/api/v1/me/import', { format: 't10-local-v2', results }, token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    return ImportResponse.parse(res.json())
  }

  async function history(app: FastifyInstance, token?: string, query = ''): Promise<HistoryPage> {
    const res = await get(app, `/api/v1/me/history${query}`, token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    return HistoryPage.parse(res.json())
  }

  async function allHistory(app: FastifyInstance, token: string, limit: number) {
    const pages: HistoryPage[] = []
    let cursor: string | null = null
    do {
      const page = await history(
        app,
        token,
        `?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      )
      pages.push(page)
      cursor = page.nextCursor
    } while (cursor !== null)
    return pages
  }

  /** Plays `steps` on a live round, mirroring them with the pure reducer. Returns the oracle's result. */
  async function playLive(
    app: FastifyInstance,
    token: string,
    body: Record<string, unknown>,
    steps: Step[],
  ): Promise<{ view: RoundView; expected: RoundResult }> {
    const started = now
    const res = await post(app, '/api/v1/rounds', body, token)
    expect(res.statusCode).toBe(201)
    let view = RoundView.parse(res.json())
    // The questions are on screen at once: the clock starts with the round (ADR-0052).
    await post(
      app,
      `/api/v1/rounds/${view.roundId}/actions`,
      { type: 'CONTINUE', position: 0 },
      token,
    )
    for (const step of steps) {
      now = started + step.at
      const action =
        step.type === 'SUBMIT'
          ? { type: 'SUBMIT', position: view.current, text: step.text }
          : step.type !== 'FINISH'
            ? { type: step.type, position: view.current }
            : { type: 'FINISH' }
      const acted = await post(app, `/api/v1/rounds/${view.roundId}/actions`, action, token)
      expect(acted.statusCode).toBe(200)
      view = RoundView.parse(acted.json())
    }
    expect(view.status).toBe('finished')
    const expected = oracle({
      mode: view.mode,
      ...(view.dateKey !== null && { dateKey: view.dateKey }),
      difficulty: view.difficulty,
      timing: view.timing,
      questionIds: view.questions.map((q) => q.questionId),
      startedAt: started,
      steps,
    })
    expect(view.score).toBe(expected.score)
    return { view, expected }
  }

  const count = async (sql: string, params: unknown[] = []) =>
    (await owner.query<{ n: number }>(`select count(*)::int as n from ${sql}`, params)).rows[0]?.n

  describe('GET /api/v1/me/history', () => {
    it('without a session: empty, and no player is created', async () => {
      const app = await make()
      expect(await history(app)).toEqual({ items: [], nextCursor: null })
      expect(await count('player')).toBe(0)
    })

    it('finished rounds only, newest first, with the breakdown the round list shows', async () => {
      const app = await make()
      const { token } = await guest(app)
      const daily = await playLive(app, token, { mode: 'daily', difficulty: 'easy' }, [
        { type: 'SUBMIT', text: rank(7), at: 1000 },
        { type: 'SUBMIT', text: 'definitely not an answer', at: 2000 },
        // Declines the second guess (ADR-0020).
        { type: 'CONTINUE', at: 3000 },
        { type: 'SKIP', at: 3000 },
        { type: 'FINISH', at: 5000 },
      ])
      now = T0 + 60_000
      const relaxed = await playLive(
        app,
        token,
        { mode: 'unlimited', difficulty: 'easy', categories: [OTHER], relaxed: true },
        [
          { type: 'SUBMIT', text: rank(10), at: 1000 },
          { type: 'FINISH', at: 400_000 },
        ],
      )
      // Abandoned (timed Unlimited left past its deadline) and playing rounds are not history.
      now = T0 + 600_000
      const left = await post(
        app,
        '/api/v1/rounds',
        {
          mode: 'unlimited',
          difficulty: 'easy',
          categories: [MAIN],
          relaxed: false,
        },
        token,
      )
      expect(left.statusCode).toBe(201)
      now += 10 * 60_000
      expect(await app.rounds.sweep()).toBe(1)
      await post(app, '/api/v1/rounds', { mode: 'daily', difficulty: 'medium' }, token)

      const page = await history(app, token)
      expect(page.nextCursor).toBeNull()
      expect(page.items).toEqual([
        {
          roundId: relaxed.view.roundId,
          source: 'live',
          mode: 'unlimited',
          dateKey: null,
          difficulty: 'easy',
          timing: 'relaxed',
          durationMs: null,
          startedAt: new Date(T0 + 60_000).toISOString(),
          finishedAt: new Date(T0 + 460_000).toISOString(),
          endReason: 'ended',
          score: 10,
          maxScore: 60,
          breakdown: { correct: 1, incorrect: 0, skipped: 5, elapsedMs: 400_000 },
        },
        {
          roundId: daily.view.roundId,
          source: 'live',
          mode: 'daily',
          dateKey: TODAY,
          difficulty: 'easy',
          timing: 'timed',
          durationMs: 180_000,
          startedAt: new Date(T0).toISOString(),
          finishedAt: new Date(T0 + 5000).toISOString(),
          endReason: 'ended',
          score: 7,
          maxScore: 60,
          // 5 s on the clock minus two 1 s rests after the answers (ADR-0010 §3a).
          breakdown: { correct: 1, incorrect: 1, skipped: 4, elapsedMs: 3000 },
        },
      ])
    })

    it('keyset pages are stable: no repeats or gaps while rounds finish between pages; ties break on id', async () => {
      const app = await make()
      const { token } = await guest(app)
      const tie = T0 - 3 * DAY
      const results = [
        ...Array.from({ length: 23 }, (_, i) => emptyRound(T0 - DAY - i * 60_000)),
        emptyRound(tie, 'tie-a'),
        emptyRound(tie, 'tie-b'),
      ]
      expect((await importResults(app, token, results)).imported).toBe(25)
      const before = (await history(app, token, '?limit=100')).items.map((i) => i.roundId)
      expect(before).toHaveLength(25)

      const first = await history(app, token, '?limit=10')
      // A round finishing between pages is newer than everything paged, so it can't shift later pages.
      now = T0 + 1000
      await playLive(
        app,
        token,
        { mode: 'unlimited', difficulty: 'easy', categories: [OTHER], relaxed: true },
        [{ type: 'FINISH', at: 1000 }],
      )
      const rest = await allHistory(app, token, 10)
      const firstCursor = first.nextCursor ?? ''
      const pagedOn: string[] = []
      for (let c: string | null = firstCursor; c !== null;) {
        const p = await history(app, token, `?limit=10&cursor=${encodeURIComponent(c)}`)
        pagedOn.push(...p.items.map((i) => i.roundId))
        c = p.nextCursor
      }
      expect([...first.items.map((i) => i.roundId), ...pagedOn]).toEqual(before)
      expect(rest.map((p) => p.items.length)).toEqual([10, 10, 6])
      expect(rest.at(-1)?.nextCursor).toBeNull()
    })

    it('a malformed cursor is 400 invalid_cursor; limit is bounded', async () => {
      const app = await make()
      const { token } = await guest(app)
      for (const cursor of ['nope', Buffer.from('1.not-a-uuid').toString('base64url')]) {
        const res = await get(app, `/api/v1/me/history?cursor=${cursor}`, token)
        expect(res.statusCode).toBe(400)
        expect(Problem.parse(res.json()).type).toBe('invalid_cursor')
      }
      expect((await get(app, '/api/v1/me/history?limit=101', token)).statusCode).toBe(400)
      expect((await get(app, '/api/v1/me/history?limit=0', token)).statusCode).toBe(400)
    })
  })

  describe('POST /api/v1/me/import (ADR-0009 §6)', () => {
    const dailyEasy = (dateKey: string, startedAt: number) =>
      oracle({
        mode: 'daily',
        dateKey,
        difficulty: 'easy',
        timing: 'timed',
        questionIds: ids(MAIN, 'easy'),
        startedAt,
        steps: [
          { type: 'SUBMIT', text: rank(3), at: 4000 },
          { type: 'SKIP', at: 6000 },
          { type: 'SUBMIT', text: `  ${rank(9)}  `, at: 9000 },
          { type: 'FINISH', at: 20_000 },
        ],
      })

    it('works out again what a miss on Hard cost, and takes nothing from older rounds (ADR-0035)', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const hard = oracle({
        mode: 'daily',
        dateKey: TODAY,
        difficulty: 'hard',
        timing: 'timed',
        questionIds: ids(MAIN, 'hard'),
        startedAt: T0 - 3600_000,
        // Question 1 is answered last, so the miss on question 3 takes only question 2's points.
        steps: [
          { type: 'SKIP', at: 1000 },
          { type: 'SUBMIT', text: rank(9), at: 4000 },
          { type: 'SUBMIT', text: 'no such answer', at: 6000 },
          { type: 'GOTO', index: 0, at: 8000 },
          { type: 'SUBMIT', text: rank(4), at: 9000 },
          { type: 'FINISH', at: 20_000 },
        ],
      })
      const claimed = {
        ...hard,
        records: hard.records.map((rec) => (rec.lost ? { ...rec, lost: 1 } : rec)),
      }
      const older = {
        ...hard,
        startedAt: hard.startedAt - 3600_000,
        finishedAt: hard.finishedAt - 3600_000,
        records: hard.records.map((rec) => ({ ...rec, lost: undefined })),
      }
      expect((await importResults(app, token, [claimed, older])).imported).toBe(2)
      const { rows } = await owner.query(
        `select r.score, sum(a.lost)::int as lost from round r join round_answer a on a.round_id = r.id
         where r.player_id = $1 group by r.id order by r.started_at`,
        [playerId],
      )
      expect(rows).toEqual([
        { score: 13, lost: 0 },
        { score: 4, lost: 9 },
      ])
    })

    it('re-scores every answer on the server; imported rounds never touch progress, streaks, attempts or jobs', async () => {
      const app = await make()
      const { playerId, token } = await guest(app)
      const honest = dailyEasy(TODAY, T0 - 3600_000)
      expect(honest.score).toBe(12)
      const res = await importResults(app, token, [inflated(honest)])
      expect(res).toEqual({ received: 1, imported: 1, alreadyImported: 0, rejected: [] })

      const { rows } = await owner.query(
        `select source, source_round_ref, leaderboard_eligible, score, status, end_reason, daily_date::text
         from round where player_id = $1`,
        [playerId],
      )
      expect(rows).toEqual([
        {
          source: 'import',
          source_round_ref: `${honest.roundId}@${honest.startedAt}`,
          leaderboard_eligible: false,
          score: 12,
          status: 'finished',
          end_reason: 'ended',
          daily_date: TODAY,
        },
      ])
      expect(await count('round_answer where points > 0')).toBe(2)
      expect(await count('daily_attempt')).toBe(0)
      expect(await count('daily_progress')).toBe(0)
      expect(await count('player_streak')).toBe(0)
      expect(await count('job')).toBe(0)

      // An imported Daily for today doesn't use up the live attempt.
      const live = await post(app, '/api/v1/rounds', { mode: 'daily', difficulty: 'easy' }, token)
      expect(live.statusCode).toBe(201)

      // It has a results page, like any finished round.
      const [item] = (await history(app, token)).items.filter((i) => i.source === 'import')
      const results = await get(app, `/api/v1/rounds/${item?.roundId}/results`, token)
      expect(results.statusCode).toBe(200)
      expect(RoundResults.parse(results.json()).questions.map((q) => q.player.points)).toEqual([
        3, 0, 9, 0, 0, 0,
      ])
    })

    it('is idempotent: a repeat (or the same round twice in one body) is alreadyImported', async () => {
      const app = await make()
      const { token } = await guest(app)
      const a = dailyEasy('2026-12-01', Date.parse('2026-12-01T09:00:00Z'))
      const b = emptyRound(T0 - 2 * DAY)
      expect(await importResults(app, token, [a, b, a])).toEqual({
        received: 3,
        imported: 2,
        alreadyImported: 1,
        rejected: [],
      })
      expect(await importResults(app, token, [b, a])).toEqual({
        received: 2,
        imported: 0,
        alreadyImported: 2,
        rejected: [],
      })
      // Same prototype round id, different start: another round (the prototype reuses ids across days).
      const again = { ...b, startedAt: b.startedAt + 1, finishedAt: b.finishedAt + 1 }
      expect((await importResults(app, token, [again])).imported).toBe(1)
      expect(await count('round')).toBe(3)
    })

    it('rejects what it cannot store, per result, and imports the rest', async () => {
      const app = await make()
      const { token } = await guest(app)
      const ok = emptyRound(T0 - DAY)
      const unknown = {
        ...ok,
        roundId: 'unknown',
        questionIds: [...ok.questionIds.slice(0, 5), 'retired-forever'],
        records: ok.records.map((r, i) => (i === 5 ? { ...r, questionId: 'retired-forever' } : r)),
      }
      const mismatched = { ...ok, roundId: 'mismatched', records: ok.records.slice(1) }
      const future = { ...ok, roundId: 'future', finishedAt: now + 3_600_000 }
      const ancient = { ...ok, roundId: 'ancient', startedAt: Date.parse('2020-01-01T00:00:00Z') }
      const dailyNoDate: ImportRoundResult = {
        ...dailyEasy(TODAY, T0 - 3600_000),
        roundId: 'no-date',
      }
      delete dailyNoDate.dateKey
      const tooLong = {
        ...ok,
        roundId: 'too-long',
        records: ok.records.map((r, i) =>
          i === 0 ? { ...r, input: 'x'.repeat(201), result: { kind: 'none' as const } } : r,
        ),
      }
      const res = await importResults(app, token, [
        unknown,
        mismatched,
        ok,
        future,
        ancient,
        dailyNoDate,
        tooLong,
      ])
      expect(res.imported).toBe(1)
      expect(res.alreadyImported).toBe(0)
      expect(res.rejected.map((r) => [r.index, r.roundId, r.reason])).toEqual([
        [0, 'unknown', 'unknown_question'],
        [1, 'mismatched', 'invalid'],
        [3, 'future', 'invalid'],
        [4, 'ancient', 'invalid'],
        [5, 'no-date', 'invalid'],
        [6, 'too-long', 'invalid'],
      ])
      expect(res.rejected[0]?.detail).toContain('retired-forever')
    })

    it('without a session it creates a guest; refused requests never do', async () => {
      const app = await make()
      const body = { format: 't10-local-v2', results: [emptyRound(T0 - DAY)] }
      const cross = await post(app, '/api/v1/me/import', body, undefined, {
        'content-type': 'application/json',
        'sec-fetch-site': 'cross-site',
      })
      expect(cross.statusCode).toBe(403)
      const wrongFormat = await post(app, '/api/v1/me/import', { ...body, format: 't10-local-v1' })
      expect(wrongFormat.statusCode).toBe(400)
      const tooMany = await post(app, '/api/v1/me/import', {
        format: 't10-local-v2',
        results: Array.from({ length: 501 }, () => emptyRound(T0 - DAY)),
      })
      expect(tooMany.statusCode).toBe(400)
      const huge = {
        format: 't10-local-v2',
        results: Array.from({ length: 200 }, (_, i) => ({
          ...emptyRound(T0 - DAY - i),
          records: emptyRound(T0 - DAY).records.map((r) => ({ ...r, input: 'y'.repeat(1000) })),
        })),
      }
      const tooBig = await post(app, '/api/v1/me/import', huge)
      expect(tooBig.statusCode).toBe(413)
      expect(await count('player')).toBe(0)

      const created = await post(app, '/api/v1/me/import', body)
      expect(created.statusCode).toBe(200)
      expect(String(created.headers['set-cookie'])).toMatch(/^__Host-t10_sid=/)
      expect(ImportResponse.parse(created.json()).imported).toBe(1)
      expect(await count('player')).toBe(1)
    })

    it('is rate limited to 5 a day per player', async () => {
      const app = await make()
      const { token } = await guest(app)
      for (let i = 0; i < 5; i++) await importResults(app, token, [])
      const res = await post(
        app,
        '/api/v1/me/import',
        { format: 't10-local-v2', results: [] },
        token,
      )
      expect(res.statusCode).toBe(429)
      expect(res.headers['retry-after']).toBeDefined()
    })
  })

  describe('GET /api/v1/me/stats', () => {
    it('without a session: zeros, and no player is created', async () => {
      const app = await make()
      const res = await get(app, '/api/v1/me/stats')
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(PlayerStats.parse(res.json())).toEqual({
        dateKey: TODAY,
        ...computeStats([], TODAY),
        dailiesCompleted: 0,
      })
      expect(await count('player')).toBe(0)
    })

    it('equals computeStats over the same rounds; streaks count live Daily rounds only', async () => {
      const app = await make()
      const { token } = await guest(app)
      // Imported: a Daily yesterday (must not make a 2-day streak), a timed hard round, a relaxed round.
      const imported = [
        oracle({
          mode: 'daily',
          dateKey: '2026-12-08',
          difficulty: 'medium',
          timing: 'timed',
          questionIds: ids(MAIN, 'medium'),
          startedAt: T0 - DAY,
          steps: [
            { type: 'SUBMIT', text: rank(1), at: 2000 },
            { type: 'SUBMIT', text: rank(10), at: 3000 },
            { type: 'FINISH', at: 4000 },
          ],
        }),
        oracle({
          mode: 'unlimited',
          difficulty: 'hard',
          timing: 'timed',
          questionIds: ids(MAIN, 'hard'),
          startedAt: T0 - 2 * DAY,
          steps: [
            { type: 'SKIP', at: 1000 },
            { type: 'SUBMIT', text: rank(5), at: 2000 },
            { type: 'FINISH', at: 70_000 },
          ],
        }),
        emptyRound(T0 - 3 * DAY),
      ]
      expect((await importResults(app, token, imported.map(inflated))).imported).toBe(3)

      const live = [
        await playLive(app, token, { mode: 'daily', difficulty: 'easy' }, [
          { type: 'SUBMIT', text: rank(8), at: 1500 },
          { type: 'SUBMIT', text: rank(8), at: 2500 },
          { type: 'FINISH', at: 3000 },
        ]),
      ]
      now = T0 + 60_000
      live.push(
        await playLive(
          app,
          token,
          { mode: 'unlimited', difficulty: 'mixed', categories: [MAIN, OTHER], relaxed: false },
          [
            { type: 'SUBMIT', text: rank(2), at: 10_000 },
            { type: 'SKIP', at: 11_000 },
            { type: 'SUBMIT', text: 'nothing', at: 12_000 },
            { type: 'FINISH', at: 15_000 },
          ],
        ),
      )

      const res = await get(app, '/api/v1/me/stats', token)
      expect(res.statusCode).toBe(200)
      const stats = PlayerStats.parse(res.json())
      const expected = computeStats(
        [...imported, ...live.map((l) => l.expected)],
        TODAY,
        categoryOf,
        [TODAY],
      )
      expect(stats).toEqual({ dateKey: TODAY, ...expected, dailiesCompleted: 0 })
      expect(stats.rounds).toBe(5)
      expect(stats.relaxedRounds).toBe(1)
      expect(stats.daily).toEqual({
        daysPlayed: 1,
        currentStreak: 1,
        longestStreak: 1,
        playedToday: true,
        lastPlayedOn: TODAY,
      })
      // Score aggregates are timed rounds only (the relaxed OTHER import is not in byCategory unless drawn).
      expect(stats.byCategory[MAIN]?.questions).toBeGreaterThan(0)
    })

    it('counts a live Daily date as completed once all three difficulties are finished', async () => {
      const app = await make()
      const { token } = await guest(app)
      const finish = [{ type: 'FINISH' as const, at: 1000 }]
      await playLive(app, token, { mode: 'daily', difficulty: 'easy' }, finish)
      await playLive(app, token, { mode: 'daily', difficulty: 'medium' }, finish)
      const before = PlayerStats.parse((await get(app, '/api/v1/me/stats', token)).json())
      expect(before.dailiesCompleted).toBe(0)
      await playLive(app, token, { mode: 'daily', difficulty: 'hard' }, finish)
      const after = PlayerStats.parse((await get(app, '/api/v1/me/stats', token)).json())
      expect(after.dailiesCompleted).toBe(1)
      expect(after.daily.daysPlayed).toBe(1)
    })
  })
})

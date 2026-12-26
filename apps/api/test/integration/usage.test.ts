import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { BANK, seedRoundContent } from './fixtures'

const templateUrl = inject('databaseUrl')
const SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
// 00:30 on 1 July in London, still 30 June in UTC.
const NOW = Date.parse('2026-06-30T23:30:00Z')

describe.skipIf(templateUrl === null)('usage counts (ADR-0034, Postgres, as t10_app)', () => {
  let dbName: string
  let role: string
  let owner: pg.Client
  let ownerDb: Database
  let appUrl: string
  const apps: FastifyInstance[] = []

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u
  }

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `usage_${suffix}`
    role = `t10_app_us_${suffix.slice(0, 12)}`
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(
      `create database ${dbName} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
    )
    await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
    await admin.end()
    const url = withDb(dbName)
    owner = new pg.Client({ connectionString: url.toString() })
    await owner.connect()
    ownerDb = createDatabase({ url: url.toString(), poolMax: 1 })
    await seedRoundContent(ownerDb.db, '2026-07-01')
    url.username = role
    url.password = 'it-only'
    appUrl = url.toString()
  })

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()))
    await owner.query('truncate usage_count')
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

  async function make(extra: Record<string, string> = {}): Promise<FastifyInstance> {
    const app = await buildApp({
      config: loadConfig({
        ...extra,
        NODE_ENV: 'test',
        DATABASE_URL: appUrl,
        SESSION_TOKEN_PEPPER: 'integration-test-pepper-0123456789abcdef',
        ROUND_SWEEP_INTERVAL_MS: '0',
        JOB_POLL_INTERVAL_MS: '0',
      }),
      clock: { now: () => NOW },
      logger: false,
    })
    apps.push(app)
    return app
  }

  const send = (app: FastifyInstance, payload: object, headers: object = SAME_ORIGIN) =>
    app.inject({ method: 'POST', url: '/api/v1/usage', headers: { ...headers }, payload })

  const rows = async () =>
    (
      await owner.query<{ day: string; event: string; detail: string; count: number }>(
        'select day::text, event, detail, count from usage_count order by event, detail',
      )
    ).rows

  it('adds up on the London day, also when they arrive together', async () => {
    const app = await make()
    const all = await Promise.all(
      Array.from({ length: 8 }, () => send(app, { event: 'visit', detail: 'new_share' })),
    )
    expect(all.map((r) => r.statusCode)).toEqual(Array(8).fill(204))
    expect(await rows()).toEqual([
      { day: '2026-07-01', event: 'visit', detail: 'new_share', count: 8 },
    ])
  })

  it('creates no player and sets no cookie', async () => {
    const res = await send(await make(), { event: 'reminder', detail: 'set' })
    expect(res.headers['set-cookie']).toBeUndefined()
    expect((await owner.query('select 1 from player')).rowCount).toBe(0)
  })

  it('counts a question only when it exists', async () => {
    const app = await make()
    const id = BANK[0]?.id ?? ''
    expect((await send(app, { event: 'question_flagged', detail: id })).statusCode).toBe(204)
    expect((await send(app, { event: 'more_info', detail: 'made-up' })).statusCode).toBe(204)
    expect(await rows()).toMatchObject([{ event: 'question_flagged', detail: id, count: 1 }])
  })

  it('refuses anything not on the list, and other sites', async () => {
    const app = await make()
    expect((await send(app, { event: 'visit', detail: 'me@example.com' })).statusCode).toBe(400)
    expect((await send(app, { event: 'typed', detail: 'text' })).statusCode).toBe(400)
    const other = { ...SAME_ORIGIN, 'sec-fetch-site': 'cross-site' }
    expect((await send(app, { event: 'visit', detail: 'new_other' }, other)).statusCode).toBe(403)
    expect(await rows()).toEqual([])
  })

  it('limits how fast one address can add to a total', async () => {
    const app = await make({ RATE_LIMIT_USAGE_PER_MINUTE: '2' })
    const codes = []
    for (let i = 0; i < 3; i++)
      codes.push((await send(app, { event: 'install', detail: 'offered' })).statusCode)
    expect(codes).toEqual([204, 204, 429])
    expect(await rows()).toMatchObject([{ count: 2 }])
  })
})

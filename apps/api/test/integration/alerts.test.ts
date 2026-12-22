import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { addDays } from '@t10/domain'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { silentReporter } from '../../src/platform/reporter'

const templateUrl = inject('databaseUrl')
// 23:30 UTC in summer is already the next day in London, which is the day the Daily goes by.
const NOW = Date.parse('2026-07-01T23:30:00Z')
const TODAY = '2026-07-02'

describe.skipIf(templateUrl === null)('alerts from jobs (Postgres, ADR-0023)', () => {
  let app: FastifyInstance
  let owner: pg.Client
  let dbName: string
  let now = NOW
  const alerts: [string, Record<string, number> | undefined][] = []
  const errors: [string, Record<string, string> | undefined][] = []

  const urlOf = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u.toString()
  }
  const admin = async (sql: string) => {
    const c = new pg.Client({ connectionString: urlOf('postgres') })
    await c.connect()
    await c.query(sql)
    await c.end()
  }

  beforeAll(async () => {
    dbName = `alerts_${randomUUID().replaceAll('-', '')}`
    await admin(
      `create database ${dbName} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
    )
    owner = new pg.Client({ connectionString: urlOf(dbName) })
    await owner.connect()
    // Published Dailies are insert-only (a trigger); the cases here each start from an empty schedule.
    await owner.query('set session_replication_role = replica')
    app = await buildApp({
      config: loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: urlOf(dbName),
        JOB_POLL_INTERVAL_MS: '0',
        ROUND_SWEEP_INTERVAL_MS: '0',
      }),
      clock: { now: () => now },
      logger: false,
      reporter: {
        ...silentReporter,
        alert: (key, _message, data) => void alerts.push([key, data]),
        error: (err, tags) => void errors.push([(err as Error).message, tags]),
      },
    })
  })
  afterAll(async () => {
    await app.close()
    await owner.end()
    await admin(`drop database ${dbName} with (force)`)
  })
  beforeEach(async () => {
    alerts.length = 0
    errors.length = 0
    now = NOW
    await owner.query('truncate job, job_schedule')
    await owner.query('truncate daily_challenge cascade')
  })

  async function publish(days: readonly number[], difficulties = ['easy', 'medium', 'hard']) {
    for (const n of days)
      for (const d of difficulties)
        await owner.query('insert into daily_challenge (daily_date, difficulty) values ($1, $2)', [
          addDays(TODAY, n),
          d,
        ])
  }
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const check = async () => {
    await app.jobs.enqueue(app.database!.db, { kind: 'content.daily_horizon', payload: {} }) // set: DATABASE_URL is
    expect(await app.jobs.runDue()).toMatchObject({ claimed: 1, succeeded: 1 })
  }

  it('alerts below 14 days after today, and not at 14', async () => {
    await publish(range(0, 14))
    await check()
    expect(alerts).toEqual([])
    await owner.query('delete from daily_challenge where daily_date = $1', [addDays(TODAY, 14)])
    await check()
    expect(alerts).toEqual([['daily-schedule', { daysAhead: 13 }]])
  })

  it('counts up to the first day that is missing or incomplete', async () => {
    await publish([...range(1, 3), ...range(5, 30)])
    await publish([4], ['easy', 'medium'])
    await check()
    expect(alerts).toEqual([['daily-schedule', { daysAhead: 3 }]])
  })

  it('is checked every day', async () => {
    await app.jobs.schedulePeriodic()
    const { rows } = await owner.query(`select 1 from job where kind = 'content.daily_horizon'`)
    expect(rows).toHaveLength(1)
  })

  it('reports a job once it has used its last attempt, not while it retries', async () => {
    await app.jobs.enqueue(app.database!.db, {
      kind: 'round_finished',
      payload: {},
      maxAttempts: 2,
    }) // as above
    expect(await app.jobs.runDue()).toMatchObject({ retried: 1 })
    expect(errors).toEqual([])
    now += 60_000
    expect(await app.jobs.runDue()).toMatchObject({ failed: 1 })
    expect(errors).toEqual([['round_finished without a roundId', { source: 'job round_finished' }]])
  })
})

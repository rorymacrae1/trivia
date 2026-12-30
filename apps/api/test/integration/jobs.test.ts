import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import { createDatabase, type Database } from '../../src/platform/db'
import {
  backoffMs,
  createJobs,
  periodKey,
  purgeFailedJobs,
  type JobHandler,
  type JobsDeps,
} from '../../src/modules/jobs'

const templateUrl = inject('databaseUrl')

const T0 = Date.parse('2026-12-09T10:00:00Z')
const LEASE = 60_000
const DAY = 86_400_000

describe('periodKey (ADR-0015 §4)', () => {
  it.each([
    ['ten-minutes', '2027-01-04T00:09:59Z', '2027-01-04T00:00'],
    ['ten-minutes', '2027-01-04T00:10:00Z', '2027-01-04T00:10'],
    ['day', '2026-12-09T23:59:59Z', '2026-12-09'],
    ['day', '2026-12-10T00:00:00Z', '2026-12-10'],
    // 2026-12-14 is a Monday.
    ['week', '2026-12-14T00:00:00Z', '2026-12-14'],
    ['week', '2026-12-20T23:59:59Z', '2026-12-14'],
    ['week', '2026-12-21T00:00:00Z', '2026-12-21'],
    ['week', '2027-01-01T12:00:00Z', '2026-12-28'],
    ['month', '2026-12-31T23:59:59Z', '2026-12'],
    ['month', '2027-01-01T00:00:00Z', '2027-01'],
  ] as const)('%s of %s → %s', (every, at, key) => {
    expect(periodKey(every, Date.parse(at))).toBe(key)
  })

  it('a task that ran by the hour runs again within ten minutes of changing', () => {
    const at = Date.parse('2027-01-04T00:10:00Z')
    expect(periodKey('ten-minutes', at) > periodKey('hour', at)).toBe(true)
  })

  it('backoff doubles from 30 s and caps at 1 h', () => {
    expect([1, 2, 3, 4, 8, 20].map(backoffMs)).toEqual([
      30_000, 60_000, 120_000, 240_000, 3_600_000, 3_600_000,
    ])
  })
})

describe.skipIf(templateUrl === null)('jobs (Postgres, as t10_app)', () => {
  let dbName: string
  let role: string
  let owner: pg.Client
  let app: Database
  let now = T0

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u
  }

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `jobs_${suffix}`
    role = `t10_app_jb_${suffix.slice(0, 12)}`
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
    url.username = role
    url.password = 'it-only'
    app = createDatabase({ url: url.toString(), poolMax: 6 })
  })

  afterEach(async () => {
    await owner.query('truncate job, job_schedule')
    now = T0
  })

  afterAll(async () => {
    await app.pool.end()
    await owner.end()
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(`drop database ${dbName} with (force)`)
    await admin.query(`drop role ${role}`)
    await admin.end()
  })

  const make = (over: Partial<JobsDeps> = {}) =>
    createJobs({ database: app, clock: { now: () => now }, leaseMs: LEASE, ...over })

  async function rows() {
    const { rows } = await owner.query<{
      id: number
      kind: string
      attempts: number
      run_at: Date
      locked_until: Date | null
      failed_at: Date | null
      last_error: string | null
    }>(
      'select id, kind, attempts, run_at, locked_until, failed_at, last_error from job order by id',
    )
    return rows
  }

  it('enqueue is transactional: rolled back → no job, committed → one, a repeated dedupe key → still one', async () => {
    const jobs = make()
    await expect(
      app.db.transaction(async (tx) => {
        await jobs.enqueue(tx, { kind: 'test.noop', payload: { n: 1 }, dedupeKey: 'k:1' })
        throw new Error('roll back')
      }),
    ).rejects.toThrow('roll back')
    expect(await rows()).toEqual([])
    await app.db.transaction((tx) =>
      jobs.enqueue(tx, { kind: 'test.noop', payload: { n: 1 }, dedupeKey: 'k:1' }),
    )
    await jobs.enqueue(app.db, { kind: 'test.noop', payload: { n: 2 }, dedupeKey: 'k:1' })
    expect(await rows()).toHaveLength(1)
  })

  it('a job is not due before run_at; once run it is deleted', async () => {
    const seen: number[] = []
    const jobs = make({
      handlers: {
        'test.ok': async (j) => {
          seen.push((j.payload as { n: number }).n)
        },
      },
    })
    await jobs.enqueue(app.db, { kind: 'test.ok', payload: { n: 1 }, runAt: T0 + 1000 })
    expect(await jobs.runDue()).toMatchObject({ claimed: 0 })
    now = T0 + 1000
    expect(await jobs.runDue()).toEqual({ claimed: 1, succeeded: 1, retried: 0, failed: 0 })
    expect(seen).toEqual([1])
    expect(await rows()).toEqual([])
  })

  it('concurrent workers run each job exactly once', async () => {
    const runs = new Map<number, number>()
    const handler: JobHandler = async (j) => {
      const n = (j.payload as { n: number }).n
      runs.set(n, (runs.get(n) ?? 0) + 1)
      await new Promise((r) => setTimeout(r, 5))
    }
    const workers = Array.from({ length: 4 }, () =>
      make({ handlers: { 'test.count': handler }, batchSize: 3 }),
    )
    for (let n = 0; n < 30; n++)
      await workers[0]?.enqueue(app.db, { kind: 'test.count', payload: { n } })
    let total = 0
    for (let pass = 0; pass < 20 && total < 30; pass++) {
      const results = await Promise.all(workers.map((w) => w.runDue()))
      total += results.reduce((s, r) => s + r.succeeded, 0)
    }
    expect(total).toBe(30)
    expect([...runs.values()].every((c) => c === 1)).toBe(true)
    expect(runs.size).toBe(30)
    expect(await rows()).toEqual([])
  })

  it('an expired lease is reclaimed, and the stale worker is fenced off from the newer attempt', async () => {
    let release: () => void = () => {}
    const blocked = new Promise<void>((r) => {
      release = r
    })
    const slow = make({ handlers: { 'test.lease': () => blocked } })
    const fast = make({
      handlers: {
        'test.lease': async () => {
          throw new Error('second attempt fails')
        },
      },
    })
    await slow.enqueue(app.db, { kind: 'test.lease', payload: {} })
    const first = slow.runDue()
    // Wait until the first worker holds the lease.
    for (let i = 0; i < 100 && (await rows())[0]?.attempts !== 1; i++)
      await new Promise((r) => setTimeout(r, 10))
    expect(await fast.runDue()).toMatchObject({ claimed: 0 })
    now = T0 + LEASE + 1
    expect(await fast.runDue()).toMatchObject({ claimed: 1, retried: 1 })
    release()
    // The stale worker "succeeds", but its delete matches attempts = 1 and the row is at attempt 2.
    expect(await first).toMatchObject({ claimed: 1, succeeded: 1 })
    expect(await rows()).toMatchObject([
      { attempts: 2, last_error: 'second attempt fails', failed_at: null },
    ])
  })

  it('failures back off, then fail permanently at max_attempts; failed rows are purged after 14 days', async () => {
    const jobs = make({
      handlers: {
        'test.fail': async () => {
          throw new Error('boom')
        },
        'jobs.purge_failed': purgeFailedJobs,
      },
    })
    await jobs.enqueue(app.db, { kind: 'test.fail', payload: {}, maxAttempts: 3 })
    expect(await jobs.runDue()).toMatchObject({ retried: 1 })
    expect((await rows())[0]).toMatchObject({
      attempts: 1,
      run_at: new Date(T0 + 30_000),
      locked_until: null,
      last_error: 'boom',
      failed_at: null,
    })
    now = T0 + 30_000 - 1
    expect(await jobs.runDue()).toMatchObject({ claimed: 0 })
    now = T0 + 30_000
    expect(await jobs.runDue()).toMatchObject({ retried: 1 })
    now += 60_000
    expect(await jobs.runDue()).toMatchObject({ failed: 1 })
    const failedAt = now
    expect((await rows())[0]).toMatchObject({ attempts: 3, failed_at: new Date(failedAt) })
    // Failed jobs are never claimed again.
    now += DAY
    expect(await jobs.runDue()).toMatchObject({ claimed: 0 })

    await jobs.enqueue(app.db, { kind: 'jobs.purge_failed', payload: {} })
    expect(await jobs.runDue()).toMatchObject({ succeeded: 1 })
    expect(await rows()).toHaveLength(1)
    now = failedAt + 14 * DAY + 1
    await jobs.enqueue(app.db, { kind: 'jobs.purge_failed', payload: {} })
    expect(await jobs.runDue()).toMatchObject({ succeeded: 1 })
    expect(await rows()).toEqual([])
  })

  it('an unknown kind fails permanently on its first claim, and the payload is never logged', async () => {
    const logged: Record<string, unknown>[] = []
    const jobs = make({
      log: { info: (o) => logged.push(o), error: (o) => logged.push(o) },
    })
    await jobs.enqueue(app.db, { kind: 'test.unknown', payload: { secret: 'do-not-log' } })
    expect(await jobs.runDue()).toMatchObject({ claimed: 1, failed: 1 })
    expect((await rows())[0]).toMatchObject({
      attempts: 1,
      failed_at: new Date(T0),
      last_error: 'no handler for job kind test.unknown',
    })
    expect(JSON.stringify(logged)).not.toContain('do-not-log')
  })

  it('periodic tasks are enqueued once per period across instances; a gap collapses into one run', async () => {
    const periodic = [
      { name: 'test.daily', every: 'day' },
      { name: 'test.weekly', every: 'week' },
    ] as const
    const a = make({ periodic })
    const b = make({ periodic })
    const counts = await Promise.all([
      a.schedulePeriodic(),
      b.schedulePeriodic(),
      a.schedulePeriodic(),
    ])
    expect(counts.reduce((s, n) => s + n, 0)).toBe(2)
    expect((await rows()).map((r) => r.kind).sort()).toEqual(['test.daily', 'test.weekly'])

    now = T0 + DAY // same week (Thursday)
    expect(await b.schedulePeriodic()).toBe(1)
    now = T0 + 10 * DAY // ten days later: one more of each, not ten
    expect(await a.schedulePeriodic()).toBe(2)
    expect(await a.schedulePeriodic()).toBe(0)
    const { rows: schedule } = await owner.query(
      'select name, last_period from job_schedule order by name',
    )
    expect(schedule).toEqual([
      { name: 'test.daily', last_period: '2026-12-19' },
      { name: 'test.weekly', last_period: '2026-12-14' },
    ])
    expect(await rows()).toHaveLength(5)
  })

  it('a claimed period is not asked about again, whichever instance claimed it', async () => {
    const periodic = [{ name: 'test.daily', every: 'day' }] as const
    const a = make({ periodic })
    const b = make({ periodic })
    expect(await a.schedulePeriodic()).toBe(1)
    expect(await b.schedulePeriodic()).toBe(0)
    // Without the memory, either instance would claim the period again.
    await owner.query(`update job_schedule set last_period = ''`)
    expect(await a.schedulePeriodic()).toBe(0)
    expect(await b.schedulePeriodic()).toBe(0)
    now = T0 + DAY
    expect(await b.schedulePeriodic()).toBe(1)
    expect(await a.schedulePeriodic()).toBe(0)
  })
})

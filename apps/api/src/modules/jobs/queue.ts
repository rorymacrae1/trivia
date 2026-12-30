import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm'
import type { Clock } from '../../platform/clock'
import type { Database, Db } from '../../platform/db'
import { job, jobSchedule } from './tables'

// ADR-0015: at-least-once jobs on Postgres. Claim in a short transaction (SKIP LOCKED), run outside it,
// complete or fail fenced on the claimed attempt number. Polling only (pooler-ready, ADR-0012 §6).

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
/** The caller's transaction (outbox) or the database itself. */
export type Writer = Db | Tx

/** Ids and enums only: no personal data, no free text, no raw player ids (ADR-0015 §2). */
export type JobPayload = Record<string, string | number | boolean | null>

export interface NewJob {
  kind: string
  payload: JobPayload
  /** Defaults to now. */
  runAt?: number
  dedupeKey?: string
  maxAttempts?: number
}

export interface ClaimedJob {
  id: number
  kind: string
  payload: unknown
  /** Including this one. */
  attempts: number
}

export interface JobContext {
  db: Db
  /** Clock time when the pass started. */
  now: number
}

/** Must be idempotent (at-least-once). The returned object, if any, is logged with the job's kind and id. */
export type JobHandler = (job: ClaimedJob, ctx: JobContext) => Promise<object | void>

export type Period = 'ten-minutes' | 'hour' | 'day' | 'week' | 'month'

export interface PeriodicTask {
  /** Schedule row name; also the job kind. */
  name: string
  every: Period
}

export interface JobLog {
  info(obj: Record<string, unknown>, msg: string): void
  error(obj: Record<string, unknown>, msg: string): void
}

export interface JobsDeps {
  database: Database | null
  clock: Clock
  handlers?: Readonly<Record<string, JobHandler>>
  periodic?: readonly PeriodicTask[]
  log?: JobLog
  /** A job that has used its last attempt (ADR-0023). Retries are only logged. */
  onFailed?: (err: unknown, kind: string) => void
  /** ADR-0015 §3 (estimate). */
  leaseMs?: number
  batchSize?: number
}

export interface RunResult {
  claimed: number
  succeeded: number
  retried: number
  failed: number
}

export interface Jobs {
  /** Inserts on `tx` (the outbox): the job exists if and only if that transaction commits. */
  enqueue(tx: Writer, job: NewJob): Promise<void>
  /** One worker pass: claims up to `batchSize` due jobs and runs them in order. */
  runDue(): Promise<RunResult>
  /** Enqueues each periodic task at most once per period, across instances. Returns the number enqueued. */
  schedulePeriodic(): Promise<number>
}

export const DEFAULT_LEASE_MS = 5 * 60_000
export const DEFAULT_BATCH_SIZE = 10
export const FAILED_RETENTION_MS = 14 * 86_400_000
const MAX_ERROR_LENGTH = 1000

/** ADR-0015 §3: 30 s, 60 s, 120 s, … capped at 1 h (estimate). `attempts` counts the one that just failed. */
export const backoffMs = (attempts: number): number =>
  Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 3_600_000)

const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** UTC period key (ADR-0015 §4). Keys of one period kind order correctly as text. */
export function periodKey(every: Period, ms: number): string {
  switch (every) {
    // Keeps the hour's key as its start, so a task can change from one to the other.
    case 'ten-minutes':
      return `${new Date(ms).toISOString().slice(0, 15)}0`
    case 'hour':
      return new Date(ms).toISOString().slice(0, 13)
    case 'day':
      return utcDate(ms)
    case 'week': {
      // Monday of the UTC week: getUTCDay() is 0 for Sunday.
      const day = new Date(ms).getUTCDay()
      return utcDate(ms - ((day + 6) % 7) * 86_400_000)
    }
    case 'month':
      return utcDate(ms).slice(0, 7)
  }
}

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).slice(0, MAX_ERROR_LENGTH)

class UnknownJobKind extends Error {
  constructor(kind: string) {
    super(`no handler for job kind ${kind}`)
  }
}

export function createJobs({
  database,
  clock,
  handlers = {},
  periodic = [],
  log,
  onFailed,
  leaseMs = DEFAULT_LEASE_MS,
  batchSize = DEFAULT_BATCH_SIZE,
}: JobsDeps): Jobs {
  const db = () => {
    if (!database) throw new Error('jobs need a database')
    return database.db
  }

  async function enqueue(tx: Writer, next: NewJob): Promise<void> {
    const now = clock.now()
    await tx
      .insert(job)
      .values({
        kind: next.kind,
        payload: next.payload,
        dedupeKey: next.dedupeKey ?? null,
        runAt: new Date(next.runAt ?? now),
        ...(next.maxAttempts !== undefined && { maxAttempts: next.maxAttempts }),
        createdAt: new Date(now),
      })
      .onConflictDoNothing({ target: job.dedupeKey })
  }

  async function claim(now: number): Promise<(ClaimedJob & { maxAttempts: number })[]> {
    const at = new Date(now)
    return db().transaction(async (tx) => {
      const due = await tx
        .select({ id: job.id })
        .from(job)
        .where(
          and(
            isNull(job.failedAt),
            lte(job.runAt, at),
            or(isNull(job.lockedUntil), lt(job.lockedUntil, at)),
          ),
        )
        .orderBy(asc(job.runAt), asc(job.id))
        .limit(batchSize)
        .for('update', { skipLocked: true })
      if (due.length === 0) return []
      const claimed = await tx
        .update(job)
        .set({ lockedUntil: new Date(now + leaseMs), attempts: sql`${job.attempts} + 1` })
        .where(
          inArray(
            job.id,
            due.map((d) => d.id),
          ),
        )
        .returning({
          id: job.id,
          kind: job.kind,
          payload: job.payload,
          attempts: job.attempts,
          maxAttempts: job.maxAttempts,
        })
      // RETURNING has no order; keep the claim order (oldest run_at first).
      const order = new Map(due.map((d, i) => [d.id, i]))
      return claimed.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    })
  }

  /** Fenced on the claimed attempt: a worker whose lease expired cannot touch the newer attempt. */
  const fence = (c: ClaimedJob) => and(eq(job.id, c.id), eq(job.attempts, c.attempts))

  async function runDue(): Promise<RunResult> {
    const now = clock.now()
    const result: RunResult = { claimed: 0, succeeded: 0, retried: 0, failed: 0 }
    const claimed = await claim(now)
    result.claimed = claimed.length
    for (const c of claimed) {
      const { maxAttempts, ...claimedJob } = c
      try {
        const handler = handlers[c.kind]
        if (!handler) throw new UnknownJobKind(c.kind)
        const summary = await handler(claimedJob, { db: db(), now })
        await db().delete(job).where(fence(c))
        result.succeeded++
        log?.info({ jobId: c.id, kind: c.kind, attempts: c.attempts, ...summary }, 'job done')
      } catch (err) {
        const at = clock.now()
        const permanent = err instanceof UnknownJobKind || c.attempts >= maxAttempts
        await db()
          .update(job)
          .set(
            permanent
              ? { failedAt: new Date(at), lockedUntil: null, lastError: errorText(err) }
              : {
                  runAt: new Date(at + backoffMs(c.attempts)),
                  lockedUntil: null,
                  lastError: errorText(err),
                },
          )
          .where(fence(c))
        if (permanent) result.failed++
        else result.retried++
        // The payload is never logged (ADR-0015 §2).
        log?.error(
          { jobId: c.id, kind: c.kind, attempts: c.attempts, permanent, err: errorText(err) },
          'job failed',
        )
        if (permanent) onFailed?.(err, c.kind)
      }
    }
    return result
  }

  /** The last period of each task known to be claimed, here or by another instance: nothing to ask the database. */
  const claimedPeriod = new Map<string, string>()

  async function schedulePeriodic(): Promise<number> {
    const now = clock.now()
    const at = new Date(now)
    let enqueued = 0
    for (const task of periodic) {
      const period = periodKey(task.every, now)
      if (claimedPeriod.get(task.name) === period) continue
      const claimed = await db().transaction(async (tx) => {
        await tx
          .insert(jobSchedule)
          .values({ name: task.name, lastPeriod: '', updatedAt: at })
          .onConflictDoNothing()
        // Atomic claim of the period: a concurrent instance re-checks the WHERE after this commits and matches nothing.
        const won = await tx
          .update(jobSchedule)
          .set({ lastPeriod: period, updatedAt: at })
          .where(and(eq(jobSchedule.name, task.name), lt(jobSchedule.lastPeriod, period)))
          .returning({ name: jobSchedule.name })
        if (won.length === 0) return false
        await enqueue(tx, {
          kind: task.name,
          payload: { period },
          dedupeKey: `${task.name}:${period}`,
        })
        return true
      })
      claimedPeriod.set(task.name, period)
      if (claimed) enqueued++
    }
    return enqueued
  }

  return { enqueue, runDue, schedulePeriodic }
}

/** Built-in `jobs.purge_failed` (ADR-0015 §4): failed jobs are kept 14 days for inspection. */
export const purgeFailedJobs: JobHandler = async (_job, { db, now }) => {
  const purged = await db
    .delete(job)
    .where(lt(job.failedAt, new Date(now - FAILED_RETENTION_MS)))
    .returning({ id: job.id })
  return { purged: purged.length }
}

import { sql } from 'drizzle-orm'
import {
  bigserial,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core'

// ADR-0015 background jobs (ADR-0011 `job` amendment, plus `failed_at` and `job_schedule`). Grants are in the
// custom migration `jobs_grants`. Neither table references player: payloads carry row ids, never personal data.
// Instants come from the injected Clock (no now() defaults).

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const job = pgTable(
  'job',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    kind: text('kind').notNull(),
    payload: jsonb('payload').notNull(),
    // Outbox keys are `<kind>:<entity id>`; a duplicate enqueue is a no-op.
    dedupeKey: text('dedupe_key').unique('job_dedupe_key'),
    runAt: timestamptz('run_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(8),
    lockedUntil: timestamptz('locked_until'),
    lastError: text('last_error'),
    failedAt: timestamptz('failed_at'),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [
    check('job_kind_check', sql`${t.kind} ~ '^[a-z][a-z0-9_.]*$'`),
    check('job_attempts_check', sql`${t.attempts} >= 0 and ${t.maxAttempts} >= 1`),
    check('job_last_error_length_check', sql`length(${t.lastError}) <= 1000`),
    // Claim scan: due, not failed.
    index('job_due_idx')
      .on(t.runAt)
      .where(sql`${t.failedAt} is null`),
    // jobs.purge_failed and failure monitoring.
    index('job_failed_at_idx')
      .on(t.failedAt)
      .where(sql`${t.failedAt} is not null`),
  ],
)

/** One row per periodic task: the last period it was enqueued for (ADR-0015 §4). */
export const jobSchedule = pgTable('job_schedule', {
  name: text('name').primaryKey(),
  lastPeriod: text('last_period').notNull(),
  updatedAt: timestamptz('updated_at').notNull(),
})

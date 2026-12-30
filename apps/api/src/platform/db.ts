import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as schema from './schema'

// Pooler-ready (ADR-0012 §6): no session state outside a transaction, no LISTEN/NOTIFY,
// no session advisory locks, no named prepared statements.

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations', import.meta.url))
export const MIGRATIONS_SCHEMA = 'drizzle'
export const MIGRATIONS_TABLE = '__drizzle_migrations'

export type Db = NodePgDatabase<typeof schema>

export interface Database {
  pool: pg.Pool
  db: Db
}

export interface DatabaseOptions {
  url: string
  poolMax: number
  onPoolError?: (err: Error) => void
}

export function createDatabase({ url, poolMax, onPoolError }: DatabaseOptions): Database {
  const pool = new pg.Pool({
    connectionString: url,
    max: poolMax,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 30_000,
  })
  // An idle client error would otherwise crash the process.
  pool.on('error', (err) => onPoolError?.(err))
  return { pool, db: drizzle(pool, { schema }) }
}

/** Number of migrations in the committed drizzle-kit journal. */
export function expectedMigrationCount(dir: string = MIGRATIONS_DIR): number {
  const journal = JSON.parse(readFileSync(`${dir}/meta/_journal.json`, 'utf8')) as {
    entries: unknown[]
  }
  return journal.entries.length
}

export interface DatabaseCheck {
  /** `permission_denied`: reachable, but the role cannot read the migration journal (a grant is missing). */
  status: 'ok' | 'down' | 'permission_denied'
  migrations?: { applied: number; expected: number }
}

const UNDEFINED_TABLE = '42P01'
const INSUFFICIENT_PRIVILEGE = '42501'
const UNIQUE_VIOLATION = '23505'
const FOREIGN_KEY_VIOLATION = '23503'

/** Raw from pg or wrapped by drizzle. */
const hasCode = (err: unknown, code: string) =>
  (err as { code?: string }).code === code ||
  (err as { cause?: { code?: string } }).cause?.code === code

/** A unique or primary-key violation. */
export const isUniqueViolation = (err: unknown): boolean => hasCode(err, UNIQUE_VIOLATION)

/** The row pointed at doesn't exist, or was deleted at the same moment. */
export const isForeignKeyViolation = (err: unknown): boolean => hasCode(err, FOREIGN_KEY_VIOLATION)

/** `status` is connectivity only; the caller decides readiness from `migrations`. */
export async function checkDatabase(pool: pg.Pool, expected: number): Promise<DatabaseCheck> {
  try {
    const res = await pool.query<{ applied: number }>(
      `select count(*)::int as applied from "${MIGRATIONS_SCHEMA}"."${MIGRATIONS_TABLE}"`,
    )
    return { status: 'ok', migrations: { applied: res.rows[0]?.applied ?? 0, expected } }
  } catch (err) {
    // Reachable but never migrated: the journal table (or its schema) does not exist yet.
    if ((err as { code?: string }).code === UNDEFINED_TABLE) {
      return { status: 'ok', migrations: { applied: 0, expected } }
    }
    if ((err as { code?: string }).code === INSUFFICIENT_PRIVILEGE)
      return { status: 'permission_denied' }
    return { status: 'down' }
  }
}

/** Ready when reachable and at or ahead of this build's migrations (expand → contract rollouts). */
export function isReady(check: DatabaseCheck): boolean {
  return (
    check.status === 'ok' &&
    check.migrations !== undefined &&
    check.migrations.applied >= check.migrations.expected
  )
}

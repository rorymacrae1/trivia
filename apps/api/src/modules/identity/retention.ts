import { sql } from 'drizzle-orm'
import type { Db } from '../../platform/db'

const DAY_MS = 86_400_000

export interface RetentionPolicy {
  /** Expired or revoked sessions are kept this long, then deleted (ADR-0009 §7: "+ 1 day"). */
  sessionGraceDays: number
  /** Guests with no session use for this long are deleted with all their data (ADR-0009 §7: 400 days). */
  inactiveGuestDays: number
  /** Rows per DELETE statement, so each transaction stays short. */
  batchSize: number
}

export interface RetentionResult {
  deleted: number
}

async function inBatches(run: () => Promise<number>, batchSize: number): Promise<number> {
  let total = 0
  for (;;) {
    const n = await run()
    total += n
    if (n < batchSize) return total
  }
}

/** Deletes sessions that expired or were revoked more than `sessionGraceDays` ago. Safe to run concurrently. */
export async function deleteExpiredSessions(
  db: Db,
  now: number,
  policy: RetentionPolicy,
): Promise<RetentionResult> {
  const cutoff = new Date(now - policy.sessionGraceDays * DAY_MS)
  const deleted = await inBatches(async () => {
    const res = await db.execute(sql`
      delete from player_session where id in (
        select id from player_session
        where expires_at <= ${cutoff} or revoked_at <= ${cutoff}
        limit ${policy.batchSize}
        for update skip locked)`)
    return res.rowCount ?? 0
  }, policy.batchSize)
  return { deleted }
}

/** Deletes sign-in codes a day after they were made: past every use, and past the daily limit that counts them. */
export async function deleteOldEmailCodes(
  db: Db,
  now: number,
  policy: RetentionPolicy,
): Promise<RetentionResult> {
  const cutoff = new Date(now - DAY_MS)
  const deleted = await inBatches(async () => {
    const res = await db.execute(sql`
      delete from email_code where id in (
        select id from email_code where created_at <= ${cutoff}
        limit ${policy.batchSize}
        for update skip locked)`)
    return res.rowCount ?? 0
  }, policy.batchSize)
  return { deleted }
}

/**
 * Deletes guests whose last session use is older than `inactiveGuestDays` and who hold no live session; every
 * player-owned row goes with them by ON DELETE CASCADE. Registered players are never deleted here.
 */
export async function deleteInactiveGuests(
  db: Db,
  now: number,
  policy: RetentionPolicy,
): Promise<RetentionResult> {
  const cutoff = new Date(now - policy.inactiveGuestDays * DAY_MS)
  const at = new Date(now)
  const deleted = await inBatches(async () => {
    const res = await db.execute(sql`
      delete from player where id in (
        select p.id from player p
        where p.kind = 'guest' and p.last_seen_at < ${cutoff}
          and not exists (
            select 1 from player_session s
            where s.player_id = p.id and s.revoked_at is null and s.expires_at > ${at})
        limit ${policy.batchSize}
        for update of p skip locked)`)
    return res.rowCount ?? 0
  }, policy.batchSize)
  return { deleted }
}

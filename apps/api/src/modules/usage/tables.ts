import { sql } from 'drizzle-orm'
import { check, date, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core'

/**
 * ADR-0034: how often something was used on a London day. Totals only: no player, session, address or time of day, so
 * it isn't player-owned data (ADR-0009 §7) and there is nothing in it to export or delete.
 */
export const usageCount = pgTable(
  'usage_count',
  {
    day: date('day', { mode: 'string' }).notNull(),
    event: text('event').notNull(),
    // A fixed word, or a question id. The contract lists what each event may carry.
    detail: text('detail').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.event, t.detail] }),
    check('usage_count_count_check', sql`${t.count} > 0`),
  ],
)

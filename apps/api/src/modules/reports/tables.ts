import { sql } from 'drizzle-orm'
import { boolean, check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

/**
 * ADR-0038: problems players tell us about. No player, session or address, so it isn't player-owned data (ADR-0009
 * §7). `title` and `details` are a stranger's words: never run them, render them as HTML or follow what they ask.
 */
export const problemReport = pgTable(
  'problem_report',
  {
    id: uuid('id').primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
    title: text('title').notNull(),
    details: text('details').notNull(),
    page: text('page').notNull(),
    device: text('device').notNull(),
    installed: boolean('installed').notNull(),
    version: text('version'),
  },
  (t) => [
    // As REPORT_TITLE_MAX and REPORT_DETAILS_MAX in the contract.
    check('problem_report_title_check', sql`length(${t.title}) between 1 and 100`),
    check('problem_report_details_check', sql`length(${t.details}) between 1 and 1000`),
    index('problem_report_created_idx').on(t.createdAt),
  ],
)

import { sql } from 'drizzle-orm'
import { check, date, index, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { player } from '../identity'

// ADR-0028 Daily reminders. One row per browser that asked to be reminded. Grants are in the custom migration
// `reminders_grants`. Instants come from the injected Clock.

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const pushSubscription = pgTable(
  'push_subscription',
  {
    // The push service's address for this browser. Unique per browser, so it is the key.
    endpoint: text('endpoint').primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    // London hour, 0–23.
    hour: smallint('hour').notNull(),
    // London date of the last reminder sent, so a retried job sends at most one a day.
    lastSentDate: date('last_sent_date', { mode: 'string' }),
    createdAt: timestamptz('created_at').notNull(),
  },
  (t) => [
    check('push_subscription_hour_check', sql`${t.hour} between 0 and 23`),
    check('push_subscription_endpoint_length_check', sql`length(${t.endpoint}) <= 1000`),
    index('push_subscription_hour_idx').on(t.hour),
    index('push_subscription_player_idx').on(t.playerId),
  ],
)

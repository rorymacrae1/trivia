import { sql } from 'drizzle-orm'
import { check, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { player } from '../identity'

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

/**
 * What each player has earned (ADR-0045). The rules and words are in `@t10/domain`; the database only checks that an id
 * looks like one, so adding an achievement needs no migration. Rows are never taken away.
 */
export const playerAchievement = pgTable(
  'player_achievement',
  {
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    achievementId: text('achievement_id').notNull(),
    /** When the round that earned it finished. */
    earnedAt: timestamptz('earned_at').notNull(),
    /** When it was first shown to the player, on any device. */
    seenAt: timestamptz('seen_at'),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.achievementId] }),
    check('player_achievement_id_check', sql`${t.achievementId} ~ '^[a-z0-9-]{1,40}$'`),
  ],
)

/**
 * The medals a player chose to show beside their name in private leagues (ADR-0048 §8), in their order. No row: none.
 * One row a player, so a choice replaces the last one whole.
 */
export const playerShownMedals = pgTable(
  'player_shown_medals',
  {
    playerId: uuid('player_id')
      .primaryKey()
      .references(() => player.id, { onDelete: 'cascade' }),
    medalIds: text('medal_ids').array().notNull(),
  },
  (t) => [check('player_shown_medals_count_check', sql`cardinality(${t.medalIds}) <= 3`)],
)

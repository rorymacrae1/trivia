import { sql } from 'drizzle-orm'
import {
  bigint,
  check,
  date,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { player } from '../identity'

// ADR-0019 weekly leagues. Points are never stored while a week runs: they are read from daily_progress. Grants are
// in the custom migration `leagues_grants`. Instants come from the injected Clock.

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })
const day = (name: string) => date(name, { mode: 'string' })
const TIERS = sql.raw(`('bronze','silver','gold','platinum','diamond')`)

/** A registered player who joined leagues. Deleting the row leaves them and removes the memberships with it. */
export const leaguePlayer = pgTable(
  'league_player',
  {
    playerId: uuid('player_id')
      .primaryKey()
      .references(() => player.id, { onDelete: 'cascade' }),
    tier: text('tier').notNull().default('bronze'),
    // London date. Dailies before it never count, so a player can't pick which guest's week to bring.
    joinedDate: day('joined_date').notNull(),
    createdAt: timestamptz('created_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [check('league_player_tier_check', sql`${t.tier} in ${TIERS}`)],
)

/** One row per week that has a league, named by its Monday (December 2026 by the 1st, ADR-0046). `settled_at` is set once every league in it is final. */
export const leagueWeek = pgTable(
  'league_week',
  {
    weekStart: day('week_start').primaryKey(),
    settledAt: timestamptz('settled_at'),
  },
  (t) => [
    check(
      'league_week_start_check',
      sql`extract(day from ${t.weekStart}) = 1 or extract(isodow from ${t.weekStart}) = 1`,
    ),
  ],
)

export const leagueGroup = pgTable(
  'league_group',
  {
    id: uuid('id').primaryKey(),
    weekStart: day('week_start')
      .notNull()
      .references(() => leagueWeek.weekStart),
    tier: text('tier').notNull(),
    createdAt: timestamptz('created_at').notNull(),
    settledAt: timestamptz('settled_at'),
  },
  (t) => [
    check('league_group_tier_check', sql`${t.tier} in ${TIERS}`),
    index('league_group_week_tier_idx').on(t.weekStart, t.tier),
  ],
)

/** A place in a league for one week: the primary key allows one per player and week. Results are set on settling. */
export const leagueMember = pgTable(
  'league_member',
  {
    playerId: uuid('player_id')
      .notNull()
      .references(() => leaguePlayer.playerId, { onDelete: 'cascade' }),
    weekStart: day('week_start').notNull(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => leagueGroup.id, { onDelete: 'cascade' }),
    placedAt: timestamptz('placed_at').notNull(),
    finalPoints: smallint('final_points'),
    finalRank: smallint('final_rank'),
    outcome: text('outcome'),
    // ADR-0024 §3: set on settling when the week looks unlike a person playing. Null: nothing to look at.
    reviewStatus: text('review_status'),
    reviewReasons: text('review_reasons').array(),
    reviewedAt: timestamptz('reviewed_at'),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.weekStart] }),
    index('league_member_group_id_idx').on(t.groupId),
    check(
      'league_member_outcome_check',
      sql`${t.outcome} is null or ${t.outcome} in ('promoted','stayed','relegated')`,
    ),
    check(
      'league_member_result_check',
      sql`(${t.outcome} is null) = (${t.finalRank} is null) and (${t.outcome} is null) = (${t.finalPoints} is null)`,
    ),
    // 31 Dailies of 180.
    check('league_member_points_check', sql`${t.finalPoints} between 0 and 5580`),
    check('league_member_rank_check', sql`${t.finalRank} >= 1`),
    check(
      'league_member_review_check',
      sql`(${t.reviewStatus} is null) = (${t.reviewReasons} is null) and (${t.reviewStatus} is null or ${t.reviewStatus} in ('held','cleared','upheld'))`,
    ),
    check(
      'league_member_reviewed_check',
      sql`(${t.reviewedAt} is not null) = coalesce(${t.reviewStatus} in ('cleared','upheld'), false)`,
    ),
    index('league_member_held_idx')
      .on(t.weekStart)
      .where(sql`${t.reviewStatus} = 'held'`),
  ],
)

/**
 * Each week a player finished first in the main league (ADR-0047 §7), for their medal. Written with the result, and
 * kept when they leave the leagues, which deletes their places.
 */
export const leagueWin = pgTable(
  'league_win',
  {
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    weekStart: day('week_start').notNull(),
    wonAt: timestamptz('won_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.weekStart] })],
)

/** ADR-0040. Holds no player: the organiser is whoever has been a member longest, so it passes on by itself. */
export const privateLeague = pgTable('private_league', {
  id: uuid('id').primaryKey(),
  // Made up by the server, never typed.
  name: text('name').notNull(),
  inviteCode: text('invite_code').notNull().unique(),
  createdAt: timestamptz('created_at').notNull(),
})

export const privateLeagueMember = pgTable(
  'private_league_member',
  {
    // Names the place to the organiser, who never sees a player id.
    id: uuid('id').primaryKey(),
    leagueId: uuid('league_id')
      .notNull()
      .references(() => privateLeague.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    // The order of joining, also between two who join in the same millisecond.
    joinedOrder: bigint('joined_order', { mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
    // London date. Dailies before it don't count, as in the main league.
    joinedDate: day('joined_date').notNull(),
  },
  (t) => [
    unique('private_league_member_once').on(t.leagueId, t.playerId),
    index('private_league_member_player_id_idx').on(t.playerId),
  ],
)

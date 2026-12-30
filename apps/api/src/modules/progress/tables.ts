import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { player } from '../identity'
import { round } from '../rounds'

// ADR-0010 §5–§6 / ADR-0011 progress tables. Written only by the round finaliser (live Daily rounds), inside the
// finishing transaction. Grants are in the custom migration `progress_grants`. Instants come from the Clock.

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const dailyProgress = pgTable(
  'daily_progress',
  {
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    // London date key the rounds are bound to (ADR-0007); never current_date.
    dailyDate: date('daily_date', { mode: 'string' }).notNull(),
    // NULL = not played, which is different from a played 0 (ADR-0010 §5.2). CASCADE like every FK into a
    // player-owned table (playerData fitness test); rounds are only deleted with their player.
    easyRoundId: uuid('easy_round_id').references(() => round.id, { onDelete: 'cascade' }),
    easyScore: smallint('easy_score'),
    mediumRoundId: uuid('medium_round_id').references(() => round.id, { onDelete: 'cascade' }),
    mediumScore: smallint('medium_score'),
    hardRoundId: uuid('hard_round_id').references(() => round.id, { onDelete: 'cascade' }),
    hardScore: smallint('hard_score'),
    playedCount: integer('played_count')
      .notNull()
      .generatedAlwaysAs(
        sql`(("easy_score" is not null)::int + ("medium_score" is not null)::int + ("hard_score" is not null)::int)`,
      ),
    totalScore: integer('total_score')
      .notNull()
      .generatedAlwaysAs(
        sql`(coalesce("easy_score", 0) + coalesce("medium_score", 0) + coalesce("hard_score", 0))`,
      ),
    firstFinishedAt: timestamptz('first_finished_at').notNull(),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.dailyDate] }),
    check(
      'daily_progress_scores_check',
      sql`coalesce(${t.easyScore}, 0) between 0 and 60 and coalesce(${t.mediumScore}, 0) between 0 and 60 and coalesce(${t.hardScore}, 0) between 0 and 60`,
    ),
    check(
      'daily_progress_pairs_check',
      sql`(${t.easyScore} is null) = (${t.easyRoundId} is null) and (${t.mediumScore} is null) = (${t.mediumRoundId} is null) and (${t.hardScore} is null) = (${t.hardRoundId} is null)`,
    ),
    // Leaderboards later (ADR-0011): (daily_date, total_score desc). FK lookups on the round columns:
    index('daily_progress_easy_round_idx').on(t.easyRoundId),
    index('daily_progress_medium_round_idx').on(t.mediumRoundId),
    index('daily_progress_hard_round_idx').on(t.hardRoundId),
  ],
)

export const playerStreak = pgTable(
  'player_streak',
  {
    playerId: uuid('player_id')
      .primaryKey()
      .references(() => player.id, { onDelete: 'cascade' }),
    currentLength: integer('current_length').notNull(),
    currentEndDate: date('current_end_date', { mode: 'string' }),
    /** The last missed day the current streak carried over (ADR-0044). */
    currentRestDate: date('current_rest_date', { mode: 'string' }),
    longestLength: integer('longest_length').notNull(),
    longestEndDate: date('longest_end_date', { mode: 'string' }),
    updatedAt: timestamptz('updated_at').notNull(),
  },
  (t) => [
    check(
      'player_streak_lengths_check',
      sql`${t.currentLength} >= 0 and ${t.longestLength} >= ${t.currentLength}`,
    ),
    check(
      'player_streak_dates_check',
      sql`(${t.currentLength} = 0) = (${t.currentEndDate} is null) and (${t.longestLength} = 0) = (${t.longestEndDate} is null)`,
    ),
    check(
      'player_streak_rest_check',
      sql`${t.currentRestDate} is null or ${t.currentRestDate} < ${t.currentEndDate}`,
    ),
  ],
)

/**
 * ADR-0017 §5: how many players finished a London Daily date with each score, per difficulty and `combined`.
 * An aggregate with no player reference, so it is not player-owned data: it is outside the ADR-0009 §7 export
 * and survives a player's deletion (counts only; the cohort threshold covers re-identification). Written in the
 * round-finishing transaction by the Daily finaliser and re-derived from daily_progress by the reconcile job.
 */
export const dailyScoreBucket = pgTable(
  'daily_score_bucket',
  {
    dailyDate: date('daily_date', { mode: 'string' }).notNull(),
    difficulty: text('difficulty').notNull(),
    score: smallint('score').notNull(),
    players: integer('players').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.dailyDate, t.difficulty, t.score] }),
    check(
      'daily_score_bucket_difficulty_check',
      sql`${t.difficulty} in ('easy','medium','hard','combined')`,
    ),
    check(
      'daily_score_bucket_score_check',
      sql`${t.score} between 0 and case when ${t.difficulty} = 'combined' then 180 else 60 end`,
    ),
    check('daily_score_bucket_players_check', sql`${t.players} >= 0`),
  ],
)

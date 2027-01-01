import { sql } from 'drizzle-orm'
import {
  bigserial,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { dailyChallenge, questionVersion } from '../content'
import { player } from '../identity'

// ADR-0010 / ADR-0011 play tables. Grants, the answered-is-terminal trigger, the t10_maint role and the
// round_action partition functions are in the custom migration `round_guards`. round_action is
// PARTITION BY RANGE (received_at) weekly: drizzle-kit cannot express that, so its CREATE TABLE in
// `round_tables` was hand-edited before first apply. Instants come from the injected Clock (no now() defaults).

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })
const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const round = pgTable(
  'round',
  {
    id: uuid('id').primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    // London date key from dailyKeyFromInstant (ADR-0007); never current_date.
    dailyDate: date('daily_date', { mode: 'string' }),
    difficulty: text('difficulty').notNull(),
    timing: text('timing').notNull(),
    categories: text('categories').array(),
    durationMs: integer('duration_ms'),
    startedAt: timestamptz('started_at').notNull(),
    // Includes credited rests: started_at + duration_ms + paused_ms (ADR-0010 §3a).
    endsAt: timestamptz('ends_at'),
    // The running rest after an answer, if any, and the rest credited so far (ADR-0010 §3a).
    pausedAt: timestamptz('paused_at'),
    pausedMs: integer('paused_ms').notNull().default(0),
    finishedAt: timestamptz('finished_at'),
    lastActionAt: timestamptz('last_action_at').notNull(),
    status: text('status').notNull().default('playing'),
    endReason: text('end_reason'),
    currentPosition: smallint('current_position').notNull().default(0),
    score: smallint('score'),
    source: text('source').notNull().default('live'),
    sourceRoundRef: text('source_round_ref'),
    /** The round's one help and the question it was used on (ADR-0020). `time` also raises duration_ms. */
    helpKind: text('help_kind'),
    helpPosition: smallint('help_position'),
    /** The question an answer was revealed on, and that answer's rank (ADR-0055). */
    revealPosition: smallint('reveal_position'),
    revealRank: smallint('reveal_rank'),
    leaderboardEligible: boolean('leaderboard_eligible').notNull().default(false),
    startIdempotencyKey: uuid('start_idempotency_key'),
  },
  (t) => [
    check('round_mode_check', sql`${t.mode} in ('daily','catchup','unlimited')`),
    check('round_difficulty_check', sql`${t.difficulty} in ('easy','medium','hard','mixed')`),
    check('round_timing_check', sql`${t.timing} in ('timed','relaxed')`),
    check('round_status_check', sql`${t.status} in ('playing','finished','abandoned')`),
    check(
      'round_end_reason_check',
      sql`${t.endReason} is null or ${t.endReason} in ('completed','expired','ended','busted')`,
    ),
    check('round_source_check', sql`${t.source} in ('live','import')`),
    check('round_daily_date_check', sql`(${t.mode} <> 'unlimited') = (${t.dailyDate} is not null)`),
    check(
      'round_daily_rules_check',
      sql`${t.mode} = 'unlimited' or (${t.timing} = 'timed' and ${t.difficulty} <> 'mixed')`,
    ),
    check('round_categories_check', sql`(${t.mode} = 'unlimited') = (${t.categories} is not null)`),
    check(
      'round_timing_columns_check',
      sql`((${t.timing} = 'relaxed') = (${t.durationMs} is null)) and ((${t.durationMs} is null) = (${t.endsAt} is null))`,
    ),
    check('round_duration_ms_check', sql`${t.durationMs} is null or ${t.durationMs} > 0`),
    check(
      'round_ends_at_check',
      sql`${t.endsAt} is null or ${t.endsAt} = ${t.startedAt} + (${t.durationMs} + ${t.pausedMs}) * interval '1 millisecond'`,
    ),
    // At most REST_MAX_MS (15 s) per answer: 6 questions and one second guess (ADR-0020), and START_WAIT_MAX_MS (30 s)
    // before the first question (ADR-0052). Only a playing timed round rests.
    check('round_paused_ms_check', sql`${t.pausedMs} between 0 and 600000`),
    check(
      'round_rest_check',
      sql`(${t.pausedAt} is null or (${t.status} = 'playing' and ${t.timing} = 'timed')) and (${t.timing} = 'timed' or ${t.pausedMs} = 0)`,
    ),
    check(
      'round_finished_check',
      sql`${t.status} = 'playing' or (${t.finishedAt} is not null and ${t.endReason} is not null and ${t.score} is not null)`,
    ),
    check(
      'round_help_check',
      sql`(${t.helpKind} is null) = (${t.helpPosition} is null) and (${t.helpKind} is null or (${t.helpKind} in ('retry','time','clue') and ${t.helpPosition} between 0 and 5 and (${t.difficulty} = 'easy' or (${t.difficulty} = 'medium' and ${t.helpKind} = 'retry'))))`,
    ),
    // On Easy the reveal is the round's one help; Medium has it beside its second guess (ADR-0055).
    check(
      'round_reveal_check',
      sql`(${t.revealPosition} is null) = (${t.revealRank} is null) and (${t.revealPosition} is null or (${t.revealPosition} between 0 and 5 and ${t.revealRank} between 1 and 5 and (${t.difficulty} = 'medium' or (${t.difficulty} = 'easy' and ${t.helpKind} is null))))`,
    ),
    check(
      'round_busted_check',
      sql`${t.endReason} is distinct from 'busted' or (${t.difficulty} = 'hard' and ${t.score} = 0)`,
    ),
    check('round_score_check', sql`${t.score} between 0 and 60`),
    check('round_current_position_check', sql`${t.currentPosition} between 0 and 5`),
    // One live attempt per Daily difficulty; daily_attempt keeps the guarantee once round is partitioned.
    uniqueIndex('round_daily_attempt_key')
      .on(t.playerId, t.dailyDate, t.difficulty)
      .where(sql`${t.mode} = 'daily' and ${t.source} = 'live'`),
    unique('round_start_idempotency_key').on(t.playerId, t.startIdempotencyKey),
    uniqueIndex('round_import_ref_key')
      .on(t.playerId, t.sourceRoundRef)
      .where(sql`${t.source} = 'import'`),
    // Player FK cascade, the Unlimited no-repeat window and history (newest first).
    index('round_player_started_at_idx').on(t.playerId, t.startedAt.desc()),
    index('round_playing_ends_at_idx')
      .on(t.endsAt)
      .where(sql`${t.status} = 'playing'`),
    index('round_relaxed_last_action_at_idx')
      .on(t.lastActionAt)
      .where(sql`${t.status} = 'playing' and ${t.timing} = 'relaxed'`),
    // Watermark for analytics export and aggregation jobs (ADR-0011 amendment, M5e).
    index('round_finished_at_idx')
      .on(t.finishedAt)
      .where(sql`${t.status} <> 'playing'`),
  ],
)

export const roundQuestion = pgTable(
  'round_question',
  {
    roundId: uuid('round_id')
      .notNull()
      .references(() => round.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    questionId: text('question_id').notNull(),
    contentVersion: integer('content_version').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.roundId, t.position] }),
    foreignKey({
      columns: [t.questionId, t.contentVersion],
      foreignColumns: [questionVersion.questionId, questionVersion.contentVersion],
    }),
    unique('round_question_unique_question').on(t.roundId, t.questionId),
    check('round_question_position_check', sql`${t.position} between 0 and 5`),
    index('round_question_question_idx').on(t.questionId, t.contentVersion),
  ],
)

export const roundAnswer = pgTable(
  'round_answer',
  {
    roundId: uuid('round_id').notNull(),
    position: smallint('position').notNull(),
    status: text('status').notNull().default('unanswered'),
    skips: smallint('skips').notNull().default(0),
    lastSkipAtMs: integer('last_skip_at_ms'),
    input: text('input'),
    resultKind: text('result_kind'),
    matchedRank: smallint('matched_rank'),
    via: text('via'),
    points: smallint('points').notNull().default(0),
    /** Taken from the score by a miss on Hard (ADR-0035). */
    lost: smallint('lost').notNull().default(0),
    /** Easy: this question's second guess is used (ADR-0035). */
    retried: boolean('retried').notNull().default(false),
    atMs: integer('at_ms'),
    answeredAt: timestamptz('answered_at'),
  },
  (t) => [
    primaryKey({ columns: [t.roundId, t.position] }),
    foreignKey({
      columns: [t.roundId, t.position],
      foreignColumns: [roundQuestion.roundId, roundQuestion.position],
    }).onDelete('cascade'),
    check('round_answer_status_check', sql`${t.status} in ('unanswered','skipped','answered')`),
    check(
      'round_answer_result_kind_check',
      sql`${t.resultKind} is null or ${t.resultKind} in ('ranked','extra','none','ambiguous','skipped','unanswered')`,
    ),
    check(
      'round_answer_via_check',
      sql`${t.via} is null or ${t.via} in ('exact','alias','fuzzy','shared')`,
    ),
    check('round_answer_skips_check', sql`${t.skips} >= 0`),
    check('round_answer_points_check', sql`${t.points} between 0 and 10`),
    check(
      'round_answer_lost_check',
      sql`${t.lost} between 0 and 60 and (${t.lost} = 0 or ${t.points} = 0)`,
    ),
    check('round_answer_input_length_check', sql`length(${t.input}) <= 200`),
    check(
      'round_answer_answered_input_check',
      sql`(${t.status} = 'answered') = (${t.input} is not null)`,
    ),
    check(
      'round_answer_matched_rank_check',
      sql`${t.matchedRank} is null or ${t.matchedRank} >= 1`,
    ),
  ],
)

export const roundAction = pgTable(
  'round_action',
  {
    id: bigserial('id', { mode: 'number' }).notNull(),
    roundId: uuid('round_id')
      .notNull()
      .references(() => round.id, { onDelete: 'cascade' }),
    idempotencyKey: uuid('idempotency_key').notNull(),
    type: text('type').notNull(),
    position: smallint('position'),
    // SHA-256 of the canonical request body; a reused key with another body is 422 (ADR-0010 §3).
    requestHash: bytea('request_hash').notNull(),
    receivedAt: timestamptz('received_at').notNull(),
    outcome: text('outcome').notNull(),
    response: jsonb('response'),
  },
  (t) => [
    // The partition key must be part of the primary key.
    primaryKey({ columns: [t.id, t.receivedAt] }),
    // Not unique: uniqueness is enforced under the round row lock (ADR-0010 §3 amended).
    index('round_action_round_key_idx').on(t.roundId, t.idempotencyKey),
    check(
      'round_action_type_check',
      sql`${t.type} in ('SUBMIT','SKIP','GOTO','FINISH','EXPIRE','CONTINUE','HELP','RETRY')`,
    ),
    check(
      'round_action_outcome_check',
      sql`${t.outcome} in ('applied','grace','rejected_late','noop','stale','suggested')`,
    ),
    check('round_action_request_hash_check', sql`octet_length(${t.requestHash}) = 32`),
  ],
)

export const dailyAttempt = pgTable(
  'daily_attempt',
  {
    playerId: uuid('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    dailyDate: date('daily_date', { mode: 'string' }).notNull(),
    difficulty: text('difficulty').notNull(),
    roundId: uuid('round_id')
      .notNull()
      .references(() => round.id, { onDelete: 'cascade' }),
    claimedAt: timestamptz('claimed_at').notNull(),
  },
  (t) => [
    // One attempt per Daily difficulty, on the day or as a catch-up (ADR-0029); survives partitioning of round (ADR-0011 amendments).
    primaryKey({ columns: [t.playerId, t.dailyDate, t.difficulty] }),
    unique('daily_attempt_round_id_key').on(t.roundId),
    foreignKey({
      columns: [t.dailyDate, t.difficulty],
      foreignColumns: [dailyChallenge.dailyDate, dailyChallenge.difficulty],
    }),
    check('daily_attempt_difficulty_check', sql`${t.difficulty} in ('easy','medium','hard')`),
  ],
)

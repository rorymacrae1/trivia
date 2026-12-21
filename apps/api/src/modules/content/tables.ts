import { sql } from 'drizzle-orm'
import {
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
} from 'drizzle-orm/pg-core'

// ADR-0011 content and daily tables. Insert-only triggers, the ten-answer constraint, the
// deferred (id, current_version) FK and the role grants are in the custom migration `content_guards`.

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })
const timestamptz = (name: string) => timestamp(name, { withTimezone: true })

export const category = pgTable('category', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  sortOrder: integer('sort_order').notNull(),
  active: boolean('active').notNull().default(true),
})

export const question = pgTable(
  'question',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => category.id),
    difficulty: text('difficulty').notNull(),
    contentType: text('content_type').notNull(),
    currentVersion: integer('current_version').notNull(),
    // Editorial fields (mutable without a new content version, ADR-0001 / ADR-0014).
    approvalStatus: text('approval_status').notNull(),
    lastVerifiedOn: date('last_verified_on', { mode: 'string' }),
    verifiedBy: text('verified_by'),
    verificationNotes: text('verification_notes'),
    sources: jsonb('sources')
      .notNull()
      .default(sql`'[]'::jsonb`),
    explanation: text('explanation'),
    // Shown before answering ("More info"): what the topic is and what the question asks for.
    explainer: text('explainer'),
    checklist: jsonb('checklist').notNull(),
    tags: text('tags').array(),
    provenance: jsonb('provenance'),
    retiredAt: timestamptz('retired_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('question_difficulty_check', sql`${t.difficulty} in ('easy','medium','hard')`),
    check('question_content_type_check', sql`${t.contentType} in ('objective','data-dependent')`),
    check(
      'question_approval_status_check',
      sql`${t.approvalStatus} in ('draft','verified','needs-review','retired')`,
    ),
    check('question_current_version_check', sql`${t.currentVersion} >= 1`),
    check(
      'question_verified_requires_date_check',
      sql`${t.approvalStatus} <> 'verified' or ${t.lastVerifiedOn} is not null`,
    ),
    check(
      'question_retired_at_check',
      sql`(${t.approvalStatus} = 'retired') = (${t.retiredAt} is not null)`,
    ),
    index('question_category_id_idx').on(t.categoryId),
    index('question_verified_pool_idx')
      .on(t.difficulty, t.categoryId)
      .where(sql`${t.approvalStatus} = 'verified'`),
  ],
)

export const questionVersion = pgTable(
  'question_version',
  {
    questionId: text('question_id')
      .notNull()
      .references(() => question.id),
    contentVersion: integer('content_version').notNull(),
    prompt: text('prompt').notNull(),
    rankHint: text('rank_hint').notNull(),
    ranking: jsonb('ranking').notNull(),
    // SHA-256 of the canonical JSON of the versioned fields (see hash.ts).
    contentHash: bytea('content_hash').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.contentVersion] }),
    check('question_version_content_version_check', sql`${t.contentVersion} >= 1`),
    check('question_version_content_hash_check', sql`octet_length(${t.contentHash}) = 32`),
  ],
)

export const questionAnswer = pgTable(
  'question_answer',
  {
    questionId: text('question_id').notNull(),
    contentVersion: integer('content_version').notNull(),
    rank: smallint('rank').notNull(),
    canonical: text('canonical').notNull(),
    value: text('value'),
    fuzzy: text('fuzzy'),
    isExtra: boolean('is_extra').generatedAlwaysAs(sql`rank > 10`),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.contentVersion, t.rank] }),
    foreignKey({
      columns: [t.questionId, t.contentVersion],
      foreignColumns: [questionVersion.questionId, questionVersion.contentVersion],
    }),
    check('question_answer_rank_check', sql`${t.rank} >= 1`),
    check(
      'question_answer_fuzzy_check',
      sql`${t.fuzzy} is null or ${t.fuzzy} in ('default','off')`,
    ),
  ],
)

export const questionAnswerAlias = pgTable(
  'question_answer_alias',
  {
    questionId: text('question_id').notNull(),
    contentVersion: integer('content_version').notNull(),
    // ADR-0002 normalisation, computed in TS at import.
    normalized: text('normalized').notNull(),
    rank: smallint('rank').notNull(),
    term: text('term').notNull(),
    isCanonical: boolean('is_canonical').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.contentVersion, t.normalized] }),
    foreignKey({
      columns: [t.questionId, t.contentVersion, t.rank],
      foreignColumns: [
        questionAnswer.questionId,
        questionAnswer.contentVersion,
        questionAnswer.rank,
      ],
    }),
    check('question_answer_alias_normalized_check', sql`length(${t.normalized}) > 0`),
    index('question_answer_alias_answer_idx').on(t.questionId, t.contentVersion, t.rank),
  ],
)

export const contentRelease = pgTable('content_release', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  gitSha: text('git_sha'),
  startedAt: timestamptz('started_at').notNull(),
  finishedAt: timestamptz('finished_at').notNull(),
  summary: jsonb('summary').notNull(),
})

export const dailyChallenge = pgTable(
  'daily_challenge',
  {
    dailyDate: date('daily_date', { mode: 'string' }).notNull(),
    difficulty: text('difficulty').notNull(),
    publishedAt: timestamptz('published_at').notNull().defaultNow(),
    sourceReleaseId: integer('source_release_id').references(() => contentRelease.id),
  },
  (t) => [
    primaryKey({ columns: [t.dailyDate, t.difficulty] }),
    check('daily_challenge_difficulty_check', sql`${t.difficulty} in ('easy','medium','hard')`),
  ],
)

export const dailyChallengeQuestion = pgTable(
  'daily_challenge_question',
  {
    dailyDate: date('daily_date', { mode: 'string' }).notNull(),
    difficulty: text('difficulty').notNull(),
    position: smallint('position').notNull(),
    questionId: text('question_id').notNull(),
    contentVersion: integer('content_version').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.dailyDate, t.difficulty, t.position] }),
    foreignKey({
      columns: [t.dailyDate, t.difficulty],
      foreignColumns: [dailyChallenge.dailyDate, dailyChallenge.difficulty],
    }),
    foreignKey({
      columns: [t.questionId, t.contentVersion],
      foreignColumns: [questionVersion.questionId, questionVersion.contentVersion],
    }),
    unique('daily_challenge_question_unique_question').on(t.dailyDate, t.difficulty, t.questionId),
    check('daily_challenge_question_position_check', sql`${t.position} between 0 and 5`),
    index('daily_challenge_question_version_idx').on(t.questionId, t.contentVersion),
  ],
)

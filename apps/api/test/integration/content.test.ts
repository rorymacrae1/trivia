import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest'
import { normalize, type Difficulty, type Question } from '@t10/domain'
import { loadCommittedContent } from '../../scripts/loadContent'
import {
  ContentImportError,
  importContent,
  type ImportInput,
} from '../../src/modules/content/import'
import { createQuestionLoader } from '../../src/modules/content/questions'
import type { ScheduleFile } from '../../src/modules/content/scheduleFile'
import { createDatabase, type Database } from '../../src/platform/db'
import { runMigrations } from '../../src/platform/migrate'

const templateUrl = inject('databaseUrl')
const TODAY = '2026-12-09'
const FUTURE = '2026-12-20'

const committed = loadCommittedContent()
const template = committed.questions[0] as Question
// Sizes come from the committed seed so growing the bank or the schedule does not break these tests.
const N = committed.questions.length
const DAYS = Object.keys(committed.schedule.entries).length

function verified(id: string, over: Partial<Question> = {}): Question {
  return {
    ...structuredClone(template),
    id,
    verification: { approvalStatus: 'verified', lastVerifiedOn: '2026-12-01', verifiedBy: 'test' },
    sources: [
      { title: 'Source', url: 'https://example.com/source', sourceRetrievedOn: '2026-12-01' },
    ],
    checklist: { ...template.checklist, answersVerified: true },
    ...over,
  }
}

const LEVELS: Difficulty[] = ['easy', 'medium', 'hard']
/** Six verified questions per difficulty, ids `fixture-<difficulty>-<n>`. */
const bank = () =>
  LEVELS.flatMap((d) =>
    Array.from({ length: 6 }, (_, i) => verified(`fixture-${d}-${i + 1}`, { difficulty: d })),
  )
const refs = (qs: Question[]) => qs.map((q) => ({ id: q.id, contentVersion: q.contentVersion }))
const of = (qs: Question[], d: Difficulty) => qs.filter((q) => q.difficulty === d)
const entry = (qs: Question[], prototype = false) => ({
  generatedAt: '2026-12-08T00:00:00.000Z',
  prototype,
  easy: refs(of(qs, 'easy')),
  medium: refs(of(qs, 'medium')),
  hard: refs(of(qs, 'hard')),
})
const scheduleOf = (entries: ScheduleFile['entries']): ScheduleFile => ({
  schemaVersion: 1,
  timeZone: 'Europe/London',
  salt: 'test',
  entries,
})

describe.skipIf(templateUrl === null)('content schema and import (Testcontainers Postgres)', () => {
  let name: string
  let url: string
  let database: Database
  let client: pg.Client

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u.toString()
  }

  beforeEach(async () => {
    const admin = new pg.Client({ connectionString: withDb('postgres') })
    await admin.connect()
    name = `content_${randomUUID().replaceAll('-', '')}`
    await admin.query(
      `create database ${name} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
    )
    await admin.end()
    url = withDb(name)
    database = createDatabase({ url, poolMax: 2 })
    client = new pg.Client({ connectionString: url })
    await client.connect()
  })

  afterEach(async () => {
    await client.end()
    await database.pool.end()
    const admin = new pg.Client({ connectionString: withDb('postgres') })
    await admin.connect()
    await admin.query(`drop database ${name} with (force)`)
    await admin.end()
  })

  const run = (over: Partial<ImportInput> = {}) =>
    importContent(database.db, { ...committed, today: TODAY, gitSha: 'test-sha', ...over })
  const count = async (table: string) =>
    ((await client.query(`select count(*)::int as n from ${table}`)).rows[0] as { n: number }).n
  const counts = async () => ({
    category: await count('category'),
    question: await count('question'),
    version: await count('question_version'),
    answer: await count('question_answer'),
    alias: await count('question_answer_alias'),
    challenge: await count('daily_challenge'),
    release: await count('content_release'),
  })

  /** Runs `sql` as `role` in a transaction that is always rolled back. */
  async function attempt(role: string | null, sql: string, params: unknown[] = []) {
    await client.query('begin')
    try {
      if (role) await client.query(`set local role ${role}`)
      return await client.query(sql, params)
    } finally {
      await client.query('rollback')
    }
  }

  describe('import', () => {
    it('imports the committed seed (every question, prototype schedule days skipped)', async () => {
      expect(DAYS).toBeGreaterThan(0)
      const summary = await run()
      expect(summary).toMatchObject({
        changed: true,
        categories: { created: 13, updated: 0 },
        questions: { created: N, newVersions: 0, editorialUpdated: 0, unchanged: 0, relabelled: 0 },
        schedule: { challengesInserted: 0, daysSkippedPrototype: DAYS, daysSkippedPast: 0 },
      })
      expect(await counts()).toMatchObject({
        category: 13,
        question: N,
        version: N,
        challenge: 0,
        release: 1,
      })
      expect(await count('question_answer where rank <= 10')).toBe(N * 10)
      expect(await count('question_answer')).toBe(
        committed.questions.reduce((n, q) => n + q.answers.length + q.extraAnswers.length, 0),
      )
      expect(await count('question_answer_alias')).toBeGreaterThanOrEqual(N * 10)
    })

    it('is idempotent: the second run is a no-op and writes nothing', async () => {
      await run()
      const before = await counts()
      const second = await run()
      expect(second.changed).toBe(false)
      expect(second.questions).toEqual({
        created: 0,
        newVersions: 0,
        editorialUpdated: 0,
        unchanged: N,
        relabelled: 0,
      })
      expect(await counts()).toEqual(before)
    })

    it('--dry-run reports the plan and leaves the database untouched', async () => {
      const summary = await run({ dryRun: true })
      expect(summary).toMatchObject({ dryRun: true, changed: true, questions: { created: N } })
      expect(await counts()).toEqual({
        category: 0,
        question: 0,
        version: 0,
        answer: 0,
        alias: 0,
        challenge: 0,
        release: 0,
      })
    })

    it('refuses a changed prompt without a contentVersion bump, and writes nothing', async () => {
      await run()
      const before = await counts()
      const changed = committed.questions.map((q, i) =>
        i === 0 ? { ...q, prompt: `${q.prompt} (edited)` } : q,
      )
      const err = await run({ questions: changed }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ContentImportError)
      expect((err as ContentImportError).problems.join('\n')).toMatch(
        /changed without bumping contentVersion/,
      )
      expect(await counts()).toEqual(before)
    })

    it('inserts a bumped version and keeps the old one', async () => {
      await run()
      const first = committed.questions[0] as Question
      const bumped = committed.questions.map((q, i) =>
        i === 0 ? { ...q, prompt: `${q.prompt} (edited)`, contentVersion: 2 } : q,
      )
      const summary = await run({ questions: bumped })
      expect(summary.questions).toMatchObject({ newVersions: 1, created: 0 })
      const rows = (
        await client.query(
          'select content_version from question_version where question_id = $1 order by 1',
          [first.id],
        )
      ).rows
      expect(rows.map((r: { content_version: number }) => r.content_version)).toEqual([1, 2])
      const current = await client.query('select current_version from question where id = $1', [
        first.id,
      ])
      expect(current.rows[0]).toEqual({ current_version: 2 })
      await expect(run({ questions: committed.questions })).rejects.toThrow(
        /older than the published 2/,
      )
    })

    it('updates editorial fields without a version bump', async () => {
      await run()
      const edited = committed.questions.map((q, i) =>
        i === 0 ? { ...q, explanation: 'New explanation' } : q,
      )
      const summary = await run({ questions: edited })
      expect(summary.questions).toMatchObject({
        editorialUpdated: 1,
        newVersions: 0,
        // Every other question in the committed bank is unchanged (the bank grows; do not hard-code its size).
        unchanged: committed.questions.length - 1,
      })
      const row = await client.query(
        'select explanation, current_version from question where id = $1',
        [(committed.questions[0] as Question).id],
      )
      expect(row.rows[0]).toEqual({ explanation: 'New explanation', current_version: 1 })
    })

    it.each([
      [
        'difficulty',
        (q: Question): Question => ({
          ...q,
          difficulty: q.difficulty === 'hard' ? 'easy' : 'hard',
        }),
      ],
      [
        'categoryId',
        (q: Question): Question => ({
          ...q,
          categoryId: (committed.categories.find((c) => c.id !== q.categoryId) as { id: string })
            .id,
        }),
      ],
      [
        'contentType',
        (q: Question): Question => ({
          ...q,
          contentType: q.contentType === 'objective' ? 'data-dependent' : 'objective',
        }),
      ],
    ])(
      'refuses a changed %s without a contentVersion bump, and writes nothing',
      async (field, change) => {
        await run()
        const before = await counts()
        const changed = committed.questions.map((q, i) => (i === 0 ? change(q) : q))
        const err = await run({ questions: changed }).catch((e: unknown) => e)
        expect(err).toBeInstanceOf(ContentImportError)
        expect((err as ContentImportError).problems.join('\n')).toMatch(
          new RegExp(`${field} changed without bumping contentVersion`),
        )
        expect(await counts()).toEqual(before)
      },
    )

    it('refuses a changed difficulty even with a bump (identity is immutable)', async () => {
      await run()
      const changed = committed.questions.map((q, i) =>
        i === 0
          ? {
              ...q,
              difficulty: q.difficulty === 'hard' ? ('easy' as const) : ('hard' as const),
              contentVersion: 2,
            }
          : q,
      )
      await expect(run({ questions: changed })).rejects.toThrow(
        /difficulty changed on a version bump/,
      )
    })

    it('relabel (staging, ADR-0018 §7): follows changed category and difficulty labels, never the content type', async () => {
      await run()
      const first = committed.questions[0] as Question
      const second = committed.questions[1] as Question
      const moved = {
        categoryId: (committed.categories.find((c) => c.id !== first.categoryId) as { id: string })
          .id,
        difficulty: first.difficulty === 'hard' ? ('easy' as const) : ('hard' as const),
      }
      const relabelled = committed.questions.map((q) =>
        q.id === first.id ? { ...q, ...moved } : q,
      )
      const summary = await run({ questions: relabelled, relabel: true })
      expect(summary.questions).toEqual({
        created: 0,
        newVersions: 0,
        editorialUpdated: 1,
        unchanged: N - 1,
        relabelled: 1,
      })
      const row = await client.query(
        'select category_id, difficulty, current_version from question where id = $1',
        [first.id],
      )
      expect(row.rows[0]).toEqual({
        category_id: moved.categoryId,
        difficulty: moved.difficulty,
        current_version: first.contentVersion,
      })
      // A second run with the same file changes nothing.
      expect(await run({ questions: relabelled, relabel: true })).toMatchObject({ changed: false })

      const retyped = relabelled.map((q) =>
        q.id === second.id
          ? {
              ...q,
              contentType:
                q.contentType === 'objective'
                  ? ('data-dependent' as const)
                  : ('objective' as const),
            }
          : q,
      )
      await expect(run({ questions: retyped, relabel: true })).rejects.toThrow(
        /contentType changed/,
      )
    })

    it('refuses to drop a question that is missing from the seed', async () => {
      await run()
      await expect(run({ questions: committed.questions.slice(1) })).rejects.toThrow(
        /missing from the seed/,
      )
    })
  })

  describe('question loader', () => {
    it('loads the whole bank in one call, each question with its own answers and aliases', async () => {
      await run()
      const pins = committed.questions.map((q) => ({
        questionId: q.id,
        contentVersion: q.contentVersion,
      }))
      const loaded = await createQuestionLoader()(database.db, pins)
      // The import drops a term that only repeats an earlier one, so aliases are compared as the keys they match by.
      const played = (q: Question) => ({
        id: q.id,
        prompt: q.prompt,
        answers: [...q.answers, ...q.extraAnswers]
          .map((a) => ({
            rank: a.rank,
            canonical: a.canonical,
            value: a.value,
            keys: [...new Set([a.canonical, ...a.aliases].map(normalize))].sort(),
          }))
          .sort((a, b) => a.rank - b.rank),
      })
      expect(loaded.map(played)).toEqual(committed.questions.map(played))
    })
  })

  describe('immutability', () => {
    it.each([
      ['question_version', "update question_version set prompt = 'x'"],
      ['question_version', 'delete from question_version'],
      ['question_answer', "update question_answer set canonical = 'x'"],
      ['question_answer', 'delete from question_answer'],
      ['question_answer_alias', "update question_answer_alias set term = 'x'"],
      ['question_answer_alias', 'delete from question_answer_alias'],
      ['question_version', 'truncate question_version cascade'],
    ])('rejects mutation of %s for every role: %s', async (_table, sql) => {
      await run()
      await expect(attempt(null, sql)).rejects.toThrow(/insert-only/)
      await expect(attempt('t10_content', sql)).rejects.toThrow(/insert-only|permission denied/)
      await expect(attempt('t10_app', sql)).rejects.toThrow(/permission denied/)
    })

    it('rejects adding an answer to an already published version', async () => {
      await run()
      const id = (committed.questions[0] as Question).id
      await expect(
        client.query(
          "insert into question_answer (question_id, content_version, rank, canonical) values ($1, 1, 11, 'late')",
          [id],
        ),
      ).rejects.toThrow(/published question_version/)
    })

    it('does not allow deleting a question or moving its version backwards', async () => {
      await run()
      await expect(attempt(null, 'delete from question')).rejects.toThrow(/retire the question/)

      const first = committed.questions[0] as Question
      const bumped = committed.questions.map((q, i) =>
        i === 0 ? { ...q, prompt: `${q.prompt} (edited)`, contentVersion: 2 } : q,
      )
      await run({ questions: bumped })
      await expect(
        attempt(null, 'update question set current_version = 1 where id = $1', [first.id]),
      ).rejects.toThrow(/current_version cannot move backwards \(2 -> 1\)/)
    })

    it('rejects adding an alias to an already published version', async () => {
      await run()
      const id = (committed.questions[0] as Question).id
      await expect(
        client.query(
          "insert into question_answer_alias (question_id, content_version, normalized, rank, term, is_canonical) values ($1, 1, 'late alias', 1, 'Late alias', false)",
          [id],
        ),
      ).rejects.toThrow(/cannot add rows to published question_version/)
    })

    it('cannot be bypassed with a temp table shadowing question_version (trigger search_path is pinned)', async () => {
      await run()
      const id = (committed.questions[0] as Question).id
      await client.query('begin')
      try {
        await client.query(
          'create temp table question_version (question_id text, content_version int, created_at timestamptz)',
        )
        await client.query('insert into pg_temp.question_version values ($1, 1, now())', [id])
        await expect(
          client.query(
            "insert into question_answer (question_id, content_version, rank, canonical) values ($1, 1, 11, 'late')",
            [id],
          ),
        ).rejects.toThrow(/cannot add rows to published question_version/)
      } finally {
        await client.query('rollback')
      }
    })

    it('has pinned search_path on every t10_* function', async () => {
      const res = await client.query(
        "select proname from pg_proc where pronamespace = 'public'::regnamespace and proname like 't10\\_%' and not coalesce(proconfig @> array['search_path=pg_catalog, public, pg_temp'], false)",
      )
      expect(res.rows).toEqual([])
    })

    it('denies TEMP on a freshly migrated database to PUBLIC, t10_app and t10_content', async () => {
      const fresh = `temp_${randomUUID().replaceAll('-', '')}`
      const admin = new pg.Client({ connectionString: withDb('postgres') })
      await admin.connect()
      await admin.query(`create database ${fresh}`)
      try {
        await runMigrations(withDb(fresh))
        const c = new pg.Client({ connectionString: withDb(fresh) })
        await c.connect()
        try {
          for (const role of ['t10_app', 't10_content']) {
            const res = await c.query(
              'select has_database_privilege($1, current_database(), $2) as allowed',
              [role, 'TEMP'],
            )
            expect(res.rows[0], role).toEqual({ allowed: false })
            await c.query('begin')
            try {
              await c.query(`set local role ${role}`)
              await expect(c.query('create temp table t (a int)')).rejects.toThrow(
                /permission denied to create temporary tables/,
              )
            } finally {
              await c.query('rollback')
            }
          }
        } finally {
          await c.end()
        }
      } finally {
        await admin.query(`drop database ${fresh} with (force)`)
        await admin.end()
      }
    })
  })

  describe('question identity columns', () => {
    it.each(['difficulty', 'category_id', 'content_type'])(
      't10_content cannot update %s',
      async (column) => {
        await run()
        const value =
          column === 'category_id'
            ? "'" + (committed.categories[1] as { id: string }).id + "'"
            : "'hard'"
        await expect(
          attempt('t10_content', `update question set ${column} = ${value}`),
        ).rejects.toThrow(/permission denied/)
      },
    )

    it('t10_content can still update editorial columns', async () => {
      await run()
      const res = await attempt('t10_content', "update question set explanation = 'x'")
      expect(res.rowCount).toBe(N)
    })
  })

  describe('ten ranked answers', () => {
    async function insertVersion(id: string, ranks: number[], opts: { aliases?: boolean } = {}) {
      await client.query(
        "insert into category (id, label, sort_order) values ('c', 'C', 0) on conflict do nothing",
      )
      await client.query('begin')
      try {
        await client.query(
          `insert into question (id, category_id, difficulty, content_type, current_version, approval_status, checklist)
           values ($1, 'c', 'easy', 'objective', 1, 'draft', '{}')`,
          [id],
        )
        await client.query(
          `insert into question_version (question_id, content_version, prompt, rank_hint, ranking, content_hash)
           values ($1, 1, 'p', 'h', '{}', decode(repeat('00', 32), 'hex'))`,
          [id],
        )
        for (const rank of ranks) {
          await client.query(
            'insert into question_answer (question_id, content_version, rank, canonical) values ($1, 1, $2, $3)',
            [id, rank, `a${rank}`],
          )
          if (opts.aliases !== false) {
            await client.query(
              'insert into question_answer_alias (question_id, content_version, normalized, rank, term, is_canonical) values ($1, 1, $2, $3, $2, true)',
              [id, `a${rank}`, rank],
            )
          }
        }
        await client.query('commit')
      } catch (err) {
        await client.query('rollback')
        throw err
      }
    }

    it('accepts ten, plus extras beyond rank 10', async () => {
      await insertVersion('ok', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
      expect(await count('question_answer')).toBe(12)
    })

    it.each([
      ['nine answers', [1, 2, 3, 4, 5, 6, 7, 8, 9]],
      ['no answers', []],
      ['ten answers with a gap (extra rank 11 instead of 10)', [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]],
    ])('rejects %s at commit', async (_label, ranks) => {
      await expect(insertVersion('bad', ranks)).rejects.toThrow(/exactly ten ranked answers/)
      expect(await count('question_version')).toBe(0)
    })

    it('rejects an answer without a canonical alias row', async () => {
      await expect(
        insertVersion('bad', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], { aliases: false }),
      ).rejects.toThrow(/canonical alias/)
    })

    it('rejects a duplicate rank per version', async () => {
      await expect(insertVersion('dup', [1, 1])).rejects.toMatchObject({ code: '23505' })
    })
  })

  describe('daily schedule', () => {
    const qs = bank()
    const easy = of(qs, 'easy')

    it('inserts verified future days, skips prototype and past days', async () => {
      const schedule = scheduleOf({
        '2026-12-08': entry(qs),
        [FUTURE]: entry(qs),
        '2026-12-21': entry(qs, true),
      })
      const summary = await run({ questions: qs, schedule })
      expect(summary.schedule).toEqual({
        challengesInserted: 3,
        challengesExisting: 0,
        daysSkippedPrototype: 1,
        daysSkippedPast: 1,
        challengesReplaced: 0,
        todayKept: 0,
      })
      expect(await count('daily_challenge')).toBe(3)
      expect(await count('daily_challenge_question')).toBe(18)
      const pinned = await client.query(
        'select question_id, content_version from daily_challenge_question where daily_date = $1 and difficulty = $2 order by position',
        [FUTURE, 'easy'],
      )
      expect(pinned.rows.map((r: { question_id: string }) => r.question_id)).toEqual(
        easy.map((q) => q.id),
      )
    })

    it('is a no-op when re-imported and refuses to change a published day', async () => {
      const schedule = scheduleOf({ [FUTURE]: entry(qs) })
      await run({ questions: qs, schedule })
      const again = await run({ questions: qs, schedule })
      expect(again).toMatchObject({
        changed: false,
        schedule: { challengesInserted: 0, challengesExisting: 3 },
      })

      const reordered = scheduleOf({ [FUTURE]: { ...entry(qs), easy: refs([...easy].reverse()) } })
      await expect(run({ questions: qs, schedule: reordered })).rejects.toThrow(/append-only/)
    })

    it('replaceFutureDays (staging, ADR-0007 §4b): republishes a changed future day, keeps today, guards stay on', async () => {
      await run({
        questions: qs,
        schedule: scheduleOf({ [TODAY]: entry(qs), [FUTURE]: entry(qs) }),
      })
      const reversed = { ...entry(qs), easy: refs([...easy].reverse()) }
      const regenerated = scheduleOf({ [TODAY]: reversed, [FUTURE]: reversed })
      // Without the flag it is still refused.
      await expect(run({ questions: qs, schedule: regenerated })).rejects.toThrow(/append-only/)

      const summary = await run({ questions: qs, schedule: regenerated, replaceFutureDays: true })
      expect(summary.schedule).toMatchObject({
        challengesReplaced: 1,
        challengesInserted: 0,
        challengesExisting: 4,
        todayKept: 1,
      })
      const pinsOf = async (date: string) =>
        (
          await client.query(
            'select question_id from daily_challenge_question where daily_date = $1 and difficulty = $2 order by position',
            [date, 'easy'],
          )
        ).rows.map((r: { question_id: string }) => r.question_id)
      expect(await pinsOf(FUTURE)).toEqual([...easy].reverse().map((q) => q.id))
      expect(await pinsOf(TODAY)).toEqual(easy.map((q) => q.id))
      expect(await count('daily_challenge')).toBe(6)
      expect(await count('daily_challenge_question')).toBe(36)
      // The insert-only guards are back on after the import.
      await expect(attempt(null, 'delete from daily_challenge')).rejects.toThrow(/insert-only/)
      await expect(attempt(null, 'delete from daily_challenge_question')).rejects.toThrow(
        /insert-only/,
      )
      // A second run with the same file changes nothing.
      expect(
        await run({ questions: qs, schedule: regenerated, replaceFutureDays: true }),
      ).toMatchObject({ changed: false, schedule: { challengesReplaced: 0 } })
    })

    it('refuses to schedule a question that is not verified', async () => {
      const drafts = [
        { ...easy[0], verification: { approvalStatus: 'draft', lastVerifiedOn: null } } as Question,
        ...qs.slice(1),
      ]
      await expect(
        run({ questions: drafts, schedule: scheduleOf({ [FUTURE]: entry(qs) }) }),
      ).rejects.toThrow(/only verified/)
    })

    it('refuses an entry that pins an unknown version', async () => {
      const pinned = entry(qs)
      pinned.easy = pinned.easy.map((r, i) => (i === 0 ? { ...r, contentVersion: 9 } : r))
      await expect(
        run({ questions: qs, schedule: scheduleOf({ [FUTURE]: pinned }) }),
      ).rejects.toThrow(/unknown fixture-easy-1@9/)
    })

    it('makes published schedule rows append-only for every role', async () => {
      await run({ questions: qs, schedule: scheduleOf({ [FUTURE]: entry(qs) }) })
      for (const sql of [
        'update daily_challenge_question set position = 5 where position = 0',
        'delete from daily_challenge_question',
        'update daily_challenge set published_at = now()',
        'delete from daily_challenge',
        'truncate daily_challenge_question',
        'truncate daily_challenge cascade',
      ]) {
        await expect(attempt(null, sql), sql).rejects.toThrow(/insert-only/)
        await expect(attempt('t10_content', sql), sql).rejects.toThrow(
          /insert-only|permission denied/,
        )
        await expect(attempt('t10_app', sql), sql).rejects.toThrow(/permission denied/)
      }
    })

    it('pins any verified question to any difficulty: the difficulty is the clock (ADR-0018)', async () => {
      // A Hard round of questions labelled easy and medium, and an Easy round of hard ones.
      const mixed = {
        ...entry(qs),
        easy: refs(of(qs, 'hard')),
        medium: refs(of(qs, 'easy')),
        hard: refs(of(qs, 'medium')),
      }
      const summary = await run({ questions: qs, schedule: scheduleOf({ [FUTURE]: mixed }) })
      expect(summary.schedule.challengesInserted).toBe(3)
      const pinned = await client.query(
        'select question_id from daily_challenge_question where daily_date = $1 and difficulty = $2 order by position',
        [FUTURE, 'easy'],
      )
      expect(pinned.rows.map((r: { question_id: string }) => r.question_id)).toEqual(
        of(qs, 'hard').map((q) => q.id),
      )
    })

    it('rejects adding a question to a published day, and a day with fewer than six', async () => {
      await run({ questions: qs, schedule: scheduleOf({ [FUTURE]: entry(qs) }) })
      await expect(
        client.query(
          "insert into daily_challenge_question (daily_date, difficulty, position, question_id, content_version) values ($1, 'easy', 6, 'fixture-easy-1', 1)",
          [FUTURE],
        ),
      ).rejects.toThrow(/cannot add questions to published daily_challenge/)

      await client.query('begin')
      try {
        await client.query(
          "insert into daily_challenge (daily_date, difficulty) values ('2027-01-01', 'easy')",
        )
        await client.query(
          "insert into daily_challenge_question (daily_date, difficulty, position, question_id, content_version) values ('2027-01-01', 'easy', 0, 'fixture-easy-1', 1)",
        )
        await expect(client.query('commit')).rejects.toThrow(/exactly six questions/)
      } finally {
        await client.query('rollback')
      }
    })
  })
})

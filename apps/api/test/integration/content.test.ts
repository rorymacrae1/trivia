import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest'
import type { Question } from '@t10/domain'
import { loadCommittedContent } from '../../scripts/loadContent'
import { ContentImportError, importContent, type ImportInput } from '../../src/modules/content/import'
import type { ScheduleFile } from '../../src/modules/content/scheduleFile'
import { createDatabase, type Database } from '../../src/platform/db'

const templateUrl = inject('databaseUrl')
const TODAY = '2026-12-09'
const FUTURE = '2026-12-20'

const committed = loadCommittedContent()
const template = committed.questions[0] as Question

function verified(id: string, over: Partial<Question> = {}): Question {
  return {
    ...structuredClone(template),
    id,
    verification: { approvalStatus: 'verified', lastVerifiedOn: '2026-12-01', verifiedBy: 'test' },
    sources: [{ title: 'Source', url: 'https://example.com/source', sourceRetrievedOn: '2026-12-01' }],
    checklist: { ...template.checklist, answersVerified: true },
    ...over,
  }
}

const bank = (n = 6) => Array.from({ length: n }, (_, i) => verified(`fixture-${i + 1}`))
const refs = (qs: Question[]) => qs.map((q) => ({ id: q.id, contentVersion: q.contentVersion }))
const entry = (qs: Question[], prototype = false) => ({
  generatedAt: '2026-12-08T00:00:00.000Z',
  prototype,
  easy: refs(qs),
  medium: refs(qs),
  hard: refs(qs),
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
    await admin.query(`create database ${name} template ${new URL(templateUrl ?? '').pathname.slice(1)}`)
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
    it('imports the committed seed (18 questions, 30 prototype schedule days skipped)', async () => {
      expect(Object.keys(committed.schedule.entries)).toHaveLength(30)
      const summary = await run()
      expect(summary).toMatchObject({
        changed: true,
        categories: { created: 12, updated: 0 },
        questions: { created: 18, newVersions: 0, editorialUpdated: 0, unchanged: 0 },
        schedule: { challengesInserted: 0, daysSkippedPrototype: 30, daysSkippedPast: 0 },
      })
      expect(await counts()).toMatchObject({ category: 12, question: 18, version: 18, challenge: 0, release: 1 })
      expect(await count('question_answer where rank <= 10')).toBe(180)
      expect(await count('question_answer')).toBe(
        committed.questions.reduce((n, q) => n + q.answers.length + q.extraAnswers.length, 0),
      )
      expect(await count('question_answer_alias')).toBeGreaterThanOrEqual(180)
    })

    it('is idempotent: the second run is a no-op and writes nothing', async () => {
      await run()
      const before = await counts()
      const second = await run()
      expect(second.changed).toBe(false)
      expect(second.questions).toEqual({ created: 0, newVersions: 0, editorialUpdated: 0, unchanged: 18 })
      expect(await counts()).toEqual(before)
    })

    it('--dry-run reports the plan and leaves the database untouched', async () => {
      const summary = await run({ dryRun: true })
      expect(summary).toMatchObject({ dryRun: true, changed: true, questions: { created: 18 } })
      expect(await counts()).toEqual({ category: 0, question: 0, version: 0, answer: 0, alias: 0, challenge: 0, release: 0 })
    })

    it('refuses a changed prompt without a contentVersion bump, and writes nothing', async () => {
      await run()
      const before = await counts()
      const changed = committed.questions.map((q, i) => (i === 0 ? { ...q, prompt: `${q.prompt} (edited)` } : q))
      const err = await run({ questions: changed }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ContentImportError)
      expect((err as ContentImportError).problems.join('\n')).toMatch(/changed without bumping contentVersion/)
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
      const rows = (await client.query('select content_version from question_version where question_id = $1 order by 1', [first.id])).rows
      expect(rows.map((r: { content_version: number }) => r.content_version)).toEqual([1, 2])
      const current = await client.query('select current_version from question where id = $1', [first.id])
      expect(current.rows[0]).toEqual({ current_version: 2 })
      await expect(run({ questions: committed.questions })).rejects.toThrow(/older than the published 2/)
    })

    it('updates editorial fields without a version bump', async () => {
      await run()
      const edited = committed.questions.map((q, i) => (i === 0 ? { ...q, explanation: 'New explanation' } : q))
      const summary = await run({ questions: edited })
      expect(summary.questions).toMatchObject({ editorialUpdated: 1, newVersions: 0, unchanged: 17 })
      const row = await client.query('select explanation, current_version from question where id = $1', [(committed.questions[0] as Question).id])
      expect(row.rows[0]).toEqual({ explanation: 'New explanation', current_version: 1 })
    })

    it('refuses to drop a question that is missing from the seed', async () => {
      await run()
      await expect(run({ questions: committed.questions.slice(1) })).rejects.toThrow(/missing from the seed/)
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
        client.query("insert into question_answer (question_id, content_version, rank, canonical) values ($1, 1, 11, 'late')", [id]),
      ).rejects.toThrow(/published question_version/)
    })

    it('does not allow deleting a question or moving its version backwards', async () => {
      await run()
      await expect(attempt(null, 'delete from question')).rejects.toThrow(/retire the question/)
      await expect(attempt(null, 'update question set current_version = 0')).rejects.toThrow()
    })
  })

  describe('ten ranked answers', () => {
    async function insertVersion(id: string, ranks: number[], opts: { aliases?: boolean } = {}) {
      await client.query("insert into category (id, label, sort_order) values ('c', 'C', 0) on conflict do nothing")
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
          await client.query("insert into question_answer (question_id, content_version, rank, canonical) values ($1, 1, $2, $3)", [id, rank, `a${rank}`])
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
      await expect(insertVersion('bad', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], { aliases: false })).rejects.toThrow(/canonical alias/)
    })

    it('rejects a duplicate rank per version', async () => {
      await expect(insertVersion('dup', [1, 1])).rejects.toMatchObject({ code: '23505' })
    })
  })

  describe('daily schedule', () => {
    const qs = bank()

    it('inserts verified future days, skips prototype and past days', async () => {
      const schedule = scheduleOf({
        '2026-12-08': entry(qs),
        [FUTURE]: entry(qs),
        '2026-12-21': entry(qs, true),
      })
      const summary = await run({ questions: qs, schedule })
      expect(summary.schedule).toEqual({ challengesInserted: 3, challengesExisting: 0, daysSkippedPrototype: 1, daysSkippedPast: 1 })
      expect(await count('daily_challenge')).toBe(3)
      expect(await count('daily_challenge_question')).toBe(18)
      const pinned = await client.query('select question_id, content_version from daily_challenge_question where daily_date = $1 and difficulty = $2 order by position', [FUTURE, 'easy'])
      expect(pinned.rows.map((r: { question_id: string }) => r.question_id)).toEqual(qs.map((q) => q.id))
    })

    it('is a no-op when re-imported and refuses to change a published day', async () => {
      const schedule = scheduleOf({ [FUTURE]: entry(qs) })
      await run({ questions: qs, schedule })
      const again = await run({ questions: qs, schedule })
      expect(again).toMatchObject({ changed: false, schedule: { challengesInserted: 0, challengesExisting: 3 } })

      const reordered = scheduleOf({ [FUTURE]: entry([...qs].reverse()) })
      await expect(run({ questions: qs, schedule: reordered })).rejects.toThrow(/append-only/)
    })

    it('refuses to schedule a question that is not verified', async () => {
      const drafts = [{ ...qs[0], verification: { approvalStatus: 'draft', lastVerifiedOn: null } } as Question, ...qs.slice(1)]
      await expect(run({ questions: drafts, schedule: scheduleOf({ [FUTURE]: entry(qs) }) })).rejects.toThrow(/only verified/)
    })

    it('refuses an entry that pins an unknown version', async () => {
      const pinned = entry(qs)
      pinned.easy = pinned.easy.map((r, i) => (i === 0 ? { ...r, contentVersion: 9 } : r))
      await expect(run({ questions: qs, schedule: scheduleOf({ [FUTURE]: pinned }) })).rejects.toThrow(/unknown fixture-1@9/)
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
        await expect(attempt('t10_content', sql), sql).rejects.toThrow(/insert-only|permission denied/)
        await expect(attempt('t10_app', sql), sql).rejects.toThrow(/permission denied/)
      }
    })

    it('rejects adding a question to a published day, and a day with fewer than six', async () => {
      await run({ questions: qs, schedule: scheduleOf({ [FUTURE]: entry(qs) }) })
      await expect(
        client.query(
          "insert into daily_challenge_question (daily_date, difficulty, position, question_id, content_version) values ($1, 'easy', 6, 'fixture-1', 1)",
          [FUTURE],
        ),
      ).rejects.toThrow()

      await client.query('begin')
      try {
        await client.query("insert into daily_challenge (daily_date, difficulty) values ('2027-01-01', 'easy')")
        await client.query(
          "insert into daily_challenge_question (daily_date, difficulty, position, question_id, content_version) values ('2027-01-01', 'easy', 0, 'fixture-1', 1)",
        )
        await expect(client.query('commit')).rejects.toThrow(/exactly six questions/)
      } finally {
        await client.query('rollback')
      }
    })
  })
})

import { and, eq, gte, sql } from 'drizzle-orm'
import { DIFFICULTIES, normalize, type Difficulty, type Question } from '@t10/domain'
import type { Db } from '../../platform/db'
import { canonicalJson, contentHash } from './hash'
import type { ScheduleFile } from './scheduleFile'
import {
  category,
  contentRelease,
  dailyChallenge,
  dailyChallengeQuestion,
  question,
  questionAnswer,
  questionAnswerAlias,
  questionVersion,
} from './tables'

export interface CategoryInput {
  id: string
  label: string
}

export interface ImportInput {
  questions: readonly Question[]
  /** Order becomes `sort_order`. */
  categories: readonly CategoryInput[]
  schedule: ScheduleFile
  /** London date key; schedule days before it are never imported (ADR-0011). */
  today: string
  gitSha?: string | null
  dryRun?: boolean
  now?: () => Date
  /**
   * STAGING ONLY (`content-import --promote-drafts --replace-future-days`, ADR-0007 §4b). Days after `today` whose
   * pins differ from the file are deleted and published again, past the insert-only guards, which are switched
   * off for that statement inside this transaction only. Today and earlier are never touched: a differing today
   * is kept as published. Refused for any day a player has an attempt on. Never set in production.
   */
  replaceFutureDays?: boolean
  /**
   * STAGING ONLY (`content-import --promote-drafts --relabel`, ADR-0018 §7). A published question follows the
   * file's category and difficulty label, which are otherwise immutable. Its content type never changes. Needs
   * the owner role: t10_content has no UPDATE grant on these columns. Never set in production.
   */
  relabel?: boolean
}

export interface ImportSummary {
  dryRun: boolean
  /** False when the database already matched the input: nothing was written. */
  changed: boolean
  categories: { created: number; updated: number }
  questions: {
    created: number
    newVersions: number
    editorialUpdated: number
    unchanged: number
    /** `relabel` only: published questions whose category or difficulty changed (also counted above). */
    relabelled: number
  }
  schedule: {
    challengesInserted: number
    challengesExisting: number
    daysSkippedPrototype: number
    daysSkippedPast: number
    /** `replaceFutureDays` only: future challenges published again with the file's questions. */
    challengesReplaced: number
    /** `replaceFutureDays` only: today's challenges that differ from the file, kept as published. */
    todayKept: number
  }
}

/** The import refused to run; the transaction was rolled back and nothing was written. */
export class ContentImportError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Content import refused:\n- ${problems.join('\n- ')}`)
    this.name = 'ContentImportError'
  }
}

class DryRunRollback extends Error {
  constructor(readonly summary: ImportSummary) {
    super('dry run')
  }
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type QuestionRow = typeof question.$inferSelect
type AnswerInsert = typeof questionAnswer.$inferInsert
type AliasInsert = typeof questionAnswerAlias.$inferInsert

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const versionKey = (id: string, version: number) => `${id}@${version}`

function answerRows(
  q: Question,
  problems: string[],
): { answers: AnswerInsert[]; aliases: AliasInsert[] } {
  const answers: AnswerInsert[] = []
  const aliases: AliasInsert[] = []
  const owner = new Map<string, number>()
  for (const a of [...q.answers, ...q.extraAnswers]) {
    answers.push({
      questionId: q.id,
      contentVersion: q.contentVersion,
      rank: a.rank,
      canonical: a.canonical,
      value: a.value ?? null,
      fuzzy: a.fuzzy ?? null,
    })
    const own = new Set<string>()
    for (const [i, term] of [a.canonical, ...a.aliases].entries()) {
      const normalized = normalize(term)
      if (!normalized) {
        problems.push(`${q.id}: "${term}" normalises to nothing`)
        continue
      }
      if (own.has(normalized)) continue
      const other = owner.get(normalized)
      if (other !== undefined) {
        problems.push(
          `${q.id}: "${term}" (rank ${a.rank}) collides with rank ${other} after normalisation`,
        )
        continue
      }
      own.add(normalized)
      owner.set(normalized, a.rank)
      aliases.push({
        questionId: q.id,
        contentVersion: q.contentVersion,
        normalized,
        rank: a.rank,
        term,
        isCanonical: i === 0,
      })
    }
  }
  return { answers, aliases }
}

// Identity columns are not editorial: t10_content has no UPDATE grant on them (ADR-0011).
const identityOf = (q: Question) => ({
  categoryId: q.categoryId,
  difficulty: q.difficulty,
  contentType: q.contentType,
})

const editorialOf = (q: Question) => ({
  approvalStatus: q.verification.approvalStatus,
  lastVerifiedOn: q.verification.lastVerifiedOn,
  verifiedBy: q.verification.verifiedBy ?? null,
  verificationNotes: q.verification.notes ?? null,
  sources: q.sources,
  explanation: q.explanation ?? null,
  explainer: q.explainer ?? null,
  checklist: q.checklist,
  tags: q.tags ?? null,
})

const identityOfRow = (r: QuestionRow) => ({
  categoryId: r.categoryId,
  difficulty: r.difficulty,
  contentType: r.contentType,
})

const editorialOfRow = (r: QuestionRow) => ({
  approvalStatus: r.approvalStatus,
  lastVerifiedOn: r.lastVerifiedOn,
  verifiedBy: r.verifiedBy,
  verificationNotes: r.verificationNotes,
  sources: r.sources,
  explanation: r.explanation,
  explainer: r.explainer,
  checklist: r.checklist,
  tags: r.tags,
})

function validateInput(input: ImportInput): string[] {
  const problems: string[] = []
  const categoryIds = new Set<string>()
  for (const c of input.categories) {
    if (categoryIds.has(c.id)) problems.push(`duplicate category ${c.id}`)
    categoryIds.add(c.id)
  }
  const ids = new Set<string>()
  for (const q of input.questions) {
    if (ids.has(q.id)) problems.push(`duplicate question id ${q.id}`)
    ids.add(q.id)
    if (!categoryIds.has(q.categoryId)) problems.push(`${q.id}: unknown category ${q.categoryId}`)
    const verifiedOn = q.verification.lastVerifiedOn
    if (verifiedOn !== null && !ISO_DATE.test(verifiedOn)) {
      problems.push(`${q.id}: lastVerifiedOn must be YYYY-MM-DD`)
    }
    answerRows(q, problems)
  }
  return problems
}

/**
 * Idempotent seed -> database import (ADR-0011 §Content migration). One transaction; refuses to change an
 * existing `(id, contentVersion)` or to drop a question. Callers pass already-loaded data, so this module
 * never imports `packages/content`.
 */
export async function importContent(db: Db, input: ImportInput): Promise<ImportSummary> {
  const preflight = validateInput(input)
  if (preflight.length > 0) throw new ContentImportError(preflight)
  const now = input.now ?? (() => new Date())
  const startedAt = now()

  try {
    return await db.transaction(async (tx) => {
      // Transaction-level, so it is safe behind a transaction pooler (ADR-0012 §6).
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('t10:content-import'))`)
      const summary = await apply(tx, input, startedAt, now)
      if (input.dryRun) {
        // Fire the deferred completeness triggers before rolling back.
        await tx.execute(sql`set constraints all immediate`)
        throw new DryRunRollback(summary)
      }
      return summary
    })
  } catch (err) {
    if (err instanceof DryRunRollback) return err.summary
    throw err
  }
}

async function apply(
  tx: Tx,
  input: ImportInput,
  startedAt: Date,
  now: () => Date,
): Promise<ImportSummary> {
  const problems: string[] = []
  const summary: ImportSummary = {
    dryRun: input.dryRun === true,
    changed: false,
    categories: { created: 0, updated: 0 },
    questions: { created: 0, newVersions: 0, editorialUpdated: 0, unchanged: 0, relabelled: 0 },
    schedule: {
      challengesInserted: 0,
      challengesExisting: 0,
      daysSkippedPrototype: 0,
      daysSkippedPast: 0,
      challengesReplaced: 0,
      todayKept: 0,
    },
  }

  // ---- plan (reads only) ----
  const existingCategories = new Map((await tx.select().from(category)).map((c) => [c.id, c]))
  const categoryInserts: (typeof category.$inferInsert)[] = []
  const categoryUpdates: (typeof category.$inferInsert)[] = []
  input.categories.forEach((c, sortOrder) => {
    const row = existingCategories.get(c.id)
    if (!row) categoryInserts.push({ id: c.id, label: c.label, sortOrder })
    else if (row.label !== c.label || row.sortOrder !== sortOrder)
      categoryUpdates.push({ id: c.id, label: c.label, sortOrder })
  })
  summary.categories = { created: categoryInserts.length, updated: categoryUpdates.length }

  const existingQuestions = new Map((await tx.select().from(question)).map((q) => [q.id, q]))
  const existingVersions = await tx
    .select({
      questionId: questionVersion.questionId,
      contentVersion: questionVersion.contentVersion,
      contentHash: questionVersion.contentHash,
    })
    .from(questionVersion)
  const hashes = new Map(
    existingVersions.map((v) => [versionKey(v.questionId, v.contentVersion), v.contentHash]),
  )
  const knownVersions = new Set(hashes.keys())
  const statusAfter = new Map([...existingQuestions].map(([id, r]) => [id, r.approvalStatus]))

  const seedIds = new Set(input.questions.map((q) => q.id))
  for (const id of existingQuestions.keys()) {
    if (!seedIds.has(id))
      problems.push(
        `${id}: present in the database but missing from the seed (set approvalStatus to retired instead)`,
      )
  }

  interface QuestionOp {
    q: Question
    kind: 'create' | 'newVersion' | 'editorial'
    retiredAt: Date | null
    relabel?: boolean
  }
  const ops: QuestionOp[] = []
  for (const q of input.questions) {
    const row = existingQuestions.get(q.id)
    const retiredAt = (r: QuestionRow | undefined) =>
      q.verification.approvalStatus === 'retired' ? (r?.retiredAt ?? now()) : null
    statusAfter.set(q.id, q.verification.approvalStatus)
    if (!row) {
      ops.push({ q, kind: 'create', retiredAt: retiredAt(undefined) })
      continue
    }
    if (q.contentVersion < row.currentVersion) {
      problems.push(
        `${q.id}: contentVersion ${q.contentVersion} is older than the published ${row.currentVersion}`,
      )
      continue
    }
    const identityChanged = Object.entries(identityOf(q))
      .filter(([k, v]) => v !== identityOfRow(row)[k as keyof ReturnType<typeof identityOfRow>])
      .map(([k]) => k)
    const relabel =
      input.relabel === true &&
      identityChanged.length > 0 &&
      !identityChanged.includes('contentType')
    if (identityChanged.length > 0 && !relabel) {
      const bumped = q.contentVersion > row.currentVersion
      problems.push(
        `${q.id}: ${identityChanged.join(', ')} changed ${bumped ? 'on a version bump' : 'without bumping contentVersion'}; ` +
          'category, difficulty and content type of a published question are immutable (retire it and add a new question)',
      )
      continue
    }
    if (q.contentVersion === row.currentVersion) {
      const stored = hashes.get(versionKey(q.id, q.contentVersion))
      if (!stored || !stored.equals(contentHash(q))) {
        problems.push(
          `${q.id}: content changed without bumping contentVersion (still ${q.contentVersion})`,
        )
        continue
      }
      const stale =
        canonicalJson(editorialOf(q)) !== canonicalJson(editorialOfRow(row)) ||
        (row.retiredAt !== null) !== (q.verification.approvalStatus === 'retired')
      if (stale || relabel) ops.push({ q, kind: 'editorial', retiredAt: retiredAt(row), relabel })
      else summary.questions.unchanged++
      continue
    }
    ops.push({ q, kind: 'newVersion', retiredAt: retiredAt(row), relabel })
  }
  for (const op of ops) {
    if (op.kind === 'create') summary.questions.created++
    else if (op.kind === 'newVersion') summary.questions.newVersions++
    else summary.questions.editorialUpdated++
    if (op.relabel) summary.questions.relabelled++
    if (op.kind !== 'editorial') knownVersions.add(versionKey(op.q.id, op.q.contentVersion))
  }

  // Schedule: only verified, non-prototype days from today on; existing days must match exactly.
  const existingPins = new Map<string, string>()
  for (const r of await tx
    .select()
    .from(dailyChallengeQuestion)
    .where(gte(dailyChallengeQuestion.dailyDate, input.today))) {
    const key = `${r.dailyDate}|${r.difficulty}`
    const pins = existingPins.get(key)?.split(',') ?? []
    pins[r.position] = versionKey(r.questionId, r.contentVersion)
    existingPins.set(key, pins.join(','))
  }
  const challenges: {
    date: string
    difficulty: Difficulty
    refs: { id: string; contentVersion: number }[]
  }[] = []
  const replaced: { date: string; difficulty: Difficulty }[] = []
  for (const date of Object.keys(input.schedule.entries).sort()) {
    const entry = input.schedule.entries[date]
    if (!entry) continue
    if (entry.prototype) {
      summary.schedule.daysSkippedPrototype++
      continue
    }
    if (date < input.today) {
      summary.schedule.daysSkippedPast++
      continue
    }
    for (const difficulty of DIFFICULTIES) {
      const refs = entry[difficulty]
      const pinned = refs.map((r) => versionKey(r.id, r.contentVersion)).join(',')
      const existing = existingPins.get(`${date}|${difficulty}`)
      let replacing = false
      if (existing !== undefined) {
        if (existing === pinned) {
          summary.schedule.challengesExisting++
          continue
        }
        if (input.replaceFutureDays && date === input.today) {
          summary.schedule.todayKept++
          continue
        }
        if (!(input.replaceFutureDays && date > input.today)) {
          problems.push(
            `${date} ${difficulty}: schedule already published with different questions (append-only)`,
          )
          continue
        }
        replacing = true
      }
      let ok = true
      for (const r of refs) {
        if (!knownVersions.has(versionKey(r.id, r.contentVersion))) {
          problems.push(`${date} ${difficulty}: pins unknown ${r.id}@${r.contentVersion}`)
          ok = false
        } else if (statusAfter.get(r.id) !== 'verified') {
          problems.push(
            `${date} ${difficulty}: ${r.id} is ${statusAfter.get(r.id)}, only verified questions can be scheduled`,
          )
          ok = false
        }
      }
      if (ok && replacing) replaced.push({ date, difficulty })
      if (ok) challenges.push({ date, difficulty, refs })
    }
  }
  if (replaced.length > 0) {
    // Plain SQL: `daily_attempt` belongs to the rounds module, which depends on this one.
    const attempted = await tx.execute<{ daily_date: string; difficulty: string }>(
      sql`select distinct daily_date::text, difficulty from daily_attempt where daily_date > ${input.today}`,
    )
    const played = new Set(attempted.rows.map((a) => `${a.daily_date}|${a.difficulty}`))
    for (const r of replaced) {
      if (played.has(`${r.date}|${r.difficulty}`))
        problems.push(`${r.date} ${r.difficulty}: has player attempts, so it cannot be replaced`)
    }
  }
  summary.schedule.challengesReplaced = replaced.length
  summary.schedule.challengesInserted = challenges.length - replaced.length

  if (problems.length > 0) throw new ContentImportError(problems)
  summary.changed =
    summary.categories.created + summary.categories.updated + ops.length + challenges.length > 0
  if (!summary.changed) return summary

  // ---- write ----
  if (categoryInserts.length > 0) await tx.insert(category).values(categoryInserts)
  for (const c of categoryUpdates) {
    await tx
      .update(category)
      .set({ label: c.label, sortOrder: c.sortOrder })
      .where(eq(category.id, c.id))
  }

  for (const { q, kind, retiredAt, relabel } of ops) {
    const editorial = { ...editorialOf(q), retiredAt }
    if (kind === 'create') {
      await tx
        .insert(question)
        .values({ id: q.id, currentVersion: q.contentVersion, ...identityOf(q), ...editorial })
    } else {
      await tx
        .update(question)
        .set({
          ...editorial,
          ...(kind === 'newVersion' ? { currentVersion: q.contentVersion } : {}),
          ...(relabel ? { categoryId: q.categoryId, difficulty: q.difficulty } : {}),
          updatedAt: sql`now()`,
        })
        .where(eq(question.id, q.id))
    }
    if (kind === 'editorial') continue
    await tx.insert(questionVersion).values({
      questionId: q.id,
      contentVersion: q.contentVersion,
      prompt: q.prompt,
      rankHint: q.rankHint,
      ranking: q.ranking,
      contentHash: contentHash(q),
    })
    const { answers, aliases } = answerRows(q, [])
    await tx.insert(questionAnswer).values(answers)
    await tx.insert(questionAnswerAlias).values(aliases)
  }

  const [release] = await tx
    .insert(contentRelease)
    .values({ gitSha: input.gitSha ?? null, startedAt, finishedAt: now(), summary })
    .returning({ id: contentRelease.id })
  if (replaced.length > 0) {
    // Staging only (see `replaceFutureDays`). DDL is transactional: the guards are back on before commit, and
    // the ACCESS EXCLUSIVE lock keeps every other session from seeing them off.
    await tx.execute(
      sql`alter table daily_challenge_question disable trigger daily_challenge_question_insert_only`,
    )
    await tx.execute(sql`alter table daily_challenge disable trigger daily_challenge_insert_only`)
    for (const r of replaced) {
      await tx
        .delete(dailyChallengeQuestion)
        .where(
          and(
            eq(dailyChallengeQuestion.dailyDate, r.date),
            eq(dailyChallengeQuestion.difficulty, r.difficulty),
          ),
        )
      await tx
        .delete(dailyChallenge)
        .where(
          and(eq(dailyChallenge.dailyDate, r.date), eq(dailyChallenge.difficulty, r.difficulty)),
        )
    }
    await tx.execute(sql`alter table daily_challenge enable trigger daily_challenge_insert_only`)
    await tx.execute(
      sql`alter table daily_challenge_question enable trigger daily_challenge_question_insert_only`,
    )
  }
  for (const c of challenges) {
    await tx
      .insert(dailyChallenge)
      .values({ dailyDate: c.date, difficulty: c.difficulty, sourceReleaseId: release?.id ?? null })
    await tx.insert(dailyChallengeQuestion).values(
      c.refs.map((r, position) => ({
        dailyDate: c.date,
        difficulty: c.difficulty,
        position,
        questionId: r.id,
        contentVersion: r.contentVersion,
      })),
    )
  }
  return summary
}

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { ExtraAnswer, Question, RankedAnswer } from '@t10/domain'
import { questionSchema } from '@t10/domain/question.schema'
import type { Db } from '../../platform/db'
import { groupBy } from '../../platform/groupBy'
import { question, questionAnswer, questionAnswerAlias, questionVersion } from './tables'

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export interface QuestionPin {
  questionId: string
  contentVersion: number
}

/** Loads domain Questions by pinned `(id, contentVersion)`, in pin order. */
export type LoadPinnedQuestions = (db: Db | Tx, pins: readonly QuestionPin[]) => Promise<Question[]>

const keyOf = (p: QuestionPin) => `${p.questionId}@${p.contentVersion}`
const answerKeyOf = (a: QuestionPin & { rank: number }) => `${keyOf(a)}#${a.rank}`
const shape = questionSchema.shape

/**
 * A versioned question is immutable (ADR-0011), so it is cached per process without expiry. Editorial fields
 * (sources, verification, checklist) are as of first load; play reads only the versioned fields.
 */
export function createQuestionLoader(): LoadPinnedQuestions {
  const cache = new Map<string, Question>()

  async function fetch(db: Db | Tx, pins: readonly QuestionPin[]): Promise<void> {
    const wanted = sql`select * from unnest(${sql.param(pins.map((p) => p.questionId))}::text[], ${sql.param(pins.map((p) => p.contentVersion))}::int[])`
    const match = (t: { questionId: AnyPgColumn; contentVersion: AnyPgColumn }) =>
      sql`(${t.questionId}, ${t.contentVersion}) in (${wanted})`
    const ids = [...new Set(pins.map((p) => p.questionId))]
    // Sequential: a transaction is one connection.
    const versions = await db.select().from(questionVersion).where(match(questionVersion))
    const rows = await db.select().from(question).where(inArray(question.id, ids))
    const answers = await db
      .select()
      .from(questionAnswer)
      .where(match(questionAnswer))
      .orderBy(asc(questionAnswer.rank))
    const aliases = await db
      .select({
        questionId: questionAnswerAlias.questionId,
        contentVersion: questionAnswerAlias.contentVersion,
        rank: questionAnswerAlias.rank,
        term: questionAnswerAlias.term,
      })
      .from(questionAnswerAlias)
      .where(and(eq(questionAnswerAlias.isCanonical, false), match(questionAnswerAlias)))
      .orderBy(asc(questionAnswerAlias.rank), asc(questionAnswerAlias.term))
    const byId = new Map(rows.map((r) => [r.id, r]))
    // Grouped once, in query order. Scanning every row for each question blocks the whole process for seconds.
    const answersOf = groupBy(answers, keyOf)
    const aliasesOf = groupBy(aliases, answerKeyOf)
    for (const v of versions) {
      const q = byId.get(v.questionId)
      if (!q) throw new Error(`question ${v.questionId} missing`)
      const key = keyOf(v)
      const entries = (answersOf.get(key) ?? []).map((a) => ({
        rank: a.rank,
        canonical: a.canonical,
        aliases: (aliasesOf.get(answerKeyOf(a)) ?? []).map((x) => x.term),
        ...(a.value !== null && { value: a.value }),
        ...(a.fuzzy !== null && { fuzzy: shape.answers.element.shape.fuzzy.parse(a.fuzzy) }),
      }))
      cache.set(key, {
        schemaVersion: 2,
        contentVersion: v.contentVersion,
        id: v.questionId,
        prompt: v.prompt,
        rankHint: v.rankHint,
        ...(q.explainer !== null && { explainer: q.explainer }),
        categoryId: q.categoryId,
        difficulty: shape.difficulty.parse(q.difficulty),
        contentType: shape.contentType.parse(q.contentType),
        ranking: shape.ranking.parse(v.ranking),
        answers: entries.filter((a): a is RankedAnswer => a.rank <= 10),
        extraAnswers: entries.filter((a): a is ExtraAnswer => a.rank > 10),
        sources: shape.sources.parse(q.sources),
        ...(q.explanation !== null && { explanation: q.explanation }),
        verification: {
          approvalStatus: shape.verification.shape.approvalStatus.parse(q.approvalStatus),
          lastVerifiedOn: q.lastVerifiedOn,
          ...(q.verifiedBy !== null && { verifiedBy: q.verifiedBy }),
          ...(q.verificationNotes !== null && { notes: q.verificationNotes }),
        },
        checklist: shape.checklist.parse(q.checklist),
        ...(q.tags !== null && { tags: q.tags }),
      })
    }
  }

  return async (db, pins) => {
    const missing = pins.filter((p) => !cache.has(keyOf(p)))
    if (missing.length > 0) await fetch(db, missing)
    return pins.map((p) => {
      const q = cache.get(keyOf(p))
      if (!q) throw new Error(`pinned question ${keyOf(p)} not found`)
      return q
    })
  }
}

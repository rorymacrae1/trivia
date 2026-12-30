import { z } from 'zod'
import { CONTENT_TYPES, DIFFICULTIES, VERIFICATION_STATUSES, type Question } from './question'

// Kept out of `question.ts` so zod stays out of the initial bundle.

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a kebab-case slug')
const text = z.string().trim().min(1)

const answerFields = {
  canonical: text,
  aliases: z.array(text).default([]),
  value: z.string().optional(),
  fuzzy: z.enum(['default', 'off']).optional(),
}

export const rankedAnswerSchema = z.object({
  rank: z.number().int().min(1).max(10),
  ...answerFields,
})

export const extraAnswerSchema = z.object({
  rank: z.number().int().min(11),
  ...answerFields,
})

export const questionSchema = z
  .object({
    schemaVersion: z.literal(2),
    contentVersion: z.number().int().min(1),
    id: slug,
    prompt: text,
    rankHint: text.max(90),
    // Shown before answering: what the topic is and what the question asks for.
    explainer: z.string().trim().min(1).max(320).optional(),
    categoryId: slug,
    difficulty: z.enum(DIFFICULTIES),
    contentType: z.enum(CONTENT_TYPES),
    ranking: z.object({
      metric: text,
      unit: z.string().optional(),
      order: z.enum(['desc', 'asc']),
      rankingEffectiveDate: text,
      methodology: text,
    }),
    answers: z.array(rankedAnswerSchema).length(10),
    extraAnswers: z.array(extraAnswerSchema).default([]),
    sources: z
      .array(
        z.object({ title: text, url: z.url({ protocol: /^https?$/ }), sourceRetrievedOn: text }),
      )
      .default([]),
    explanation: z.string().optional(),
    verification: z.object({
      approvalStatus: z.enum(VERIFICATION_STATUSES),
      lastVerifiedOn: z.string().nullable(),
      verifiedBy: z.string().optional(),
      notes: z.string().optional(),
    }),
    // Human-judged checklist items 1, 3, 8, 10 (docs/adr/0001 addendum).
    checklist: z
      .object({
        clearAndUnambiguous: z.boolean().default(false),
        answersVerified: z.boolean().default(false),
        difficultyAppropriate: z.boolean().default(false),
        interestingReveal: z.boolean().default(false),
        reviewerNote: z.string().default(''),
      })
      .prefault({}),
    tags: z.array(z.string()).optional(),
    // Editorial, not part of the content hash (ADR-0014 §6): where a draft came from.
    provenance: z
      .object({
        origin: z.enum(['ai', 'human']),
        model: z.string().optional(),
        promptVersion: z.string().optional(),
        batchId: z.string().optional(),
        generatedOn: text,
      })
      .optional(),
    matchingFixtures: z
      .object({ accept: z.array(z.string()), reject: z.array(z.string()) })
      .optional(),
  })
  .superRefine((q, ctx) => {
    const ranks = new Set(q.answers.map((a) => a.rank))
    if (ranks.size !== 10) {
      ctx.addIssue({ code: 'custom', path: ['answers'], message: 'ranks 1..10 must be unique' })
    }
    const extra = new Set(q.extraAnswers.map((a) => a.rank))
    if (extra.size !== q.extraAnswers.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['extraAnswers'],
        message: 'extra ranks must be unique',
      })
    }
    if (q.verification.approvalStatus === 'verified') {
      if (q.sources.length < 1 || !q.verification.lastVerifiedOn) {
        ctx.addIssue({
          code: 'custom',
          path: ['verification'],
          message: 'verified requires a source and lastVerifiedOn',
        })
      }
      if (!q.checklist.answersVerified) {
        ctx.addIssue({
          code: 'custom',
          path: ['checklist', 'answersVerified'],
          message: 'verified requires checklist.answersVerified',
        })
      }
    }
  })

export interface QuestionLoadError {
  index: number
  id?: string
  message: string
}

export interface QuestionLoadResult {
  questions: Question[]
  errors: QuestionLoadError[]
}

/** Validates each item on its own so one bad question doesn't discard the bank. Duplicate ids are rejected. */
export function parseQuestions(raw: unknown): QuestionLoadResult {
  const questions: Question[] = []
  const errors: QuestionLoadError[] = []
  if (!Array.isArray(raw)) {
    return { questions, errors: [{ index: -1, message: 'question bank must be an array' }] }
  }
  const seen = new Set<string>()
  raw.forEach((item: unknown, index) => {
    const parsed = questionSchema.safeParse(item)
    if (!parsed.success) {
      const id =
        typeof (item as { id?: unknown } | null)?.id === 'string'
          ? (item as { id: string }).id
          : undefined
      const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
      errors.push({ index, id, message })
      return
    }
    if (seen.has(parsed.data.id)) {
      errors.push({ index, id: parsed.data.id, message: 'duplicate id' })
      return
    }
    seen.add(parsed.data.id)
    questions.push(parsed.data)
  })
  return { questions, errors }
}

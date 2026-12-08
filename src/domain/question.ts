import type { z } from 'zod'
import type { extraAnswerSchema, questionSchema, rankedAnswerSchema } from './question.schema'

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

export const VERIFICATION_STATUSES = ['draft', 'verified', 'needs-review', 'retired'] as const
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number]

export type Question = z.infer<typeof questionSchema>
export type RankedAnswer = z.infer<typeof rankedAnswerSchema>
export type ExtraAnswer = z.infer<typeof extraAnswerSchema>

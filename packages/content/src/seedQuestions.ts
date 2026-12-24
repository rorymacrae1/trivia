import { parseQuestions } from '@t10/domain/question.schema'
import raw from './questions.seed.json'

const loaded = parseQuestions(raw)

export const seedQuestions = loaded.questions
export const seedErrors = loaded.errors

/** Most of the seed is still `draft`, so Daily needs these until enough questions are verified (ADR-0001 says verified only). */
export const SEED_DAILY_STATUSES = ['verified', 'draft'] as const

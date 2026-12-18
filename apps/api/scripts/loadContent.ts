import { categories, seedErrors, seedQuestions } from '@t10/content'
import rawSchedule from '@t10/content/daily-schedule.json'
import { ContentImportError, type ImportInput } from '../src/modules/content/import'
import { scheduleFileSchema } from '../src/modules/content/scheduleFile'

/** The only place in apps/api that reads packages/content (ADR-0008 §1). Validates before returning. */
export function loadCommittedContent(): Pick<ImportInput, 'questions' | 'categories' | 'schedule'> {
  if (seedErrors.length > 0) {
    throw new ContentImportError(
      seedErrors.map((e) => `seed[${e.index}] ${e.id ?? ''}: ${e.message}`),
    )
  }
  const schedule = scheduleFileSchema.safeParse(rawSchedule)
  if (!schedule.success) {
    throw new ContentImportError(
      schedule.error.issues.map((i) => `daily-schedule.json ${i.path.join('.')}: ${i.message}`),
    )
  }
  return {
    questions: seedQuestions,
    categories: categories.map(({ id, label }) => ({ id, label })),
    schedule: schedule.data,
  }
}

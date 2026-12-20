import { userInfo } from 'node:os'
import { join } from 'node:path'
import { categories, type Category } from '../src/categories'
import { CONTENT_ROOT, DRAFTS_DIR, LOG_PATH, RETIRED_PATH } from '../pipeline/files'

/** Everything the review app reads and writes. Tests point it at a temp folder. */
export interface Workspace {
  draftsDir: string
  bankPath: string
  retiredPath: string
  logPath: string
  schedulePath: string
  categories: readonly Category[]
  /** Who approves: recorded as `verifiedBy`. */
  reviewer: string
  now: () => Date
}

export function defaultWorkspace(): Workspace {
  return {
    draftsDir: DRAFTS_DIR,
    bankPath: join(CONTENT_ROOT, 'src/questions.seed.json'),
    retiredPath: RETIRED_PATH,
    logPath: LOG_PATH,
    schedulePath: join(CONTENT_ROOT, 'src/daily-schedule.json'),
    categories,
    reviewer: process.env.T10_REVIEWER ?? userInfo().username,
    now: () => new Date(),
  }
}

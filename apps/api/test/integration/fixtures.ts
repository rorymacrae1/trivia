import type { Difficulty, Question } from '@t10/domain'
import { loadCommittedContent } from '../../scripts/loadContent'
import { importContent } from '../../src/modules/content/import'
import type { Db } from '../../src/platform/db'

const committed = loadCommittedContent()
export const template = committed.questions[0] as Question
export const MAIN = template.categoryId
export const OTHER = committed.categories.find((c) => c.id !== MAIN)?.id ?? ''
/** An imported category with no questions in BANK: a pool smaller than a round. */
export const EMPTY = committed.categories.find((c) => c.id !== MAIN && c.id !== OTHER)?.id ?? ''
/** Two of its answers share a title: The Lion King (2019) at #1 and (1994) at #8 (ADR-0025). */
const sharedTitles = committed.questions.find(
  (q) => q.id === 'film-highest-grossing-musical-films-worldwide',
) as Question
const LEVELS: Difficulty[] = ['easy', 'medium', 'hard']

function verified(id: string, over: Partial<Question> = {}): Question {
  return {
    ...structuredClone(template),
    id,
    prompt: `Prompt for ${id}?`,
    verification: { approvalStatus: 'verified', lastVerifiedOn: '2026-12-01', verifiedBy: 'test' },
    sources: [
      { title: 'Source', url: `https://example.com/source/${id}`, sourceRetrievedOn: '2026-12-01' },
    ],
    checklist: { ...template.checklist, answersVerified: true },
    ...over,
  }
}

/** Six verified questions per difficulty in MAIN, plus six easy ones in OTHER. */
export const BANK: Question[] = [
  ...LEVELS.flatMap((d) =>
    Array.from({ length: 6 }, (_, i) => verified(`round-${d}-${i + 1}`, { difficulty: d })),
  ),
  ...Array.from({ length: 6 }, (_, i) =>
    verified(`round-other-${i + 1}`, { difficulty: 'easy', categoryId: OTHER }),
  ),
]

/** Six questions in EMPTY whose answers share a title, for a test file that imports them on top of BANK. */
export const SHARED_TITLES: Question[] = Array.from({ length: 6 }, (_, i) =>
  verified(`round-shared-${i + 1}`, {
    categoryId: EMPTY,
    answers: sharedTitles.answers,
    extraAnswers: sharedTitles.extraAnswers,
  }),
)

/** The MAIN questions of one difficulty, in the order the Daily pins them. */
export const dailyRefs = (d: Difficulty) =>
  BANK.filter((q) => q.categoryId === MAIN && q.difficulty === d).map((q) => ({
    id: q.id,
    contentVersion: q.contentVersion,
  }))

/**
 * Imports BANK (and `more` questions) and publishes a Daily for `date` and any `moreDates` (every difficulty).
 * `db` must be the owner.
 */
export async function seedRoundContent(
  db: Db,
  date: string,
  moreDates: readonly string[] = [],
  more: readonly Question[] = [],
): Promise<void> {
  const dates = [date, ...moreDates].sort()
  const entry = {
    generatedAt: '2026-12-08T00:00:00.000Z',
    prototype: false,
    easy: dailyRefs('easy'),
    medium: dailyRefs('medium'),
    hard: dailyRefs('hard'),
  }
  await importContent(db, {
    questions: [...BANK, ...more],
    categories: committed.categories,
    schedule: {
      schemaVersion: 1,
      timeZone: 'Europe/London',
      salt: 'test',
      entries: Object.fromEntries(dates.map((d) => [d, entry])),
    },
    // Import publishes only dates from `today` on.
    today: dates[0] ?? date,
    gitSha: 'test-sha',
  })
}

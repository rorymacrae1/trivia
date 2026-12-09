import seed from '@t10/content/questions.seed.json'
import type { Difficulty } from '../data/categories'
import type { FeedbackVM } from '../lib/feedback'

export { parseRoundId, difficultyLabel } from '../lib/roundId'
export type { FeedbackVM }

export interface MockAnswer {
  rank: number
  canonical: string
  value: string
}

export interface MockQuestion {
  id: string
  prompt: string
  categoryId: string
  difficulty: string
  explanation: string
  answers: MockAnswer[]
}

export interface RoundQuestionVM {
  number: number
  prompt: string
  input: string | null
  outcome: FeedbackVM
  points: number
  top10: MockAnswer[]
  explanation: string
}

const seedQuestions = seed as MockQuestion[]

// Scripted outcomes. No matching happens in M1.
const script: Array<{ pick?: number; miss?: string; skip?: true }> = [
  { pick: 7 },
  { miss: 'Argon' },
  { pick: 10 },
  { pick: 3 },
  { skip: true },
  { pick: 8 },
]

export const mockRound: RoundQuestionVM[] = seedQuestions.slice(0, 6).map((q, i) => {
  const s = script[i] ?? {}
  const hit = s.pick === undefined ? undefined : q.answers.find((a) => a.rank === s.pick)
  const outcome: FeedbackVM = hit
    ? { kind: 'hit', rank: hit.rank, canonical: hit.canonical }
    : s.skip
      ? { kind: 'skipped' }
      : { kind: 'miss' }
  return {
    number: i + 1,
    prompt: q.prompt,
    input: hit ? hit.canonical : (s.miss ?? null),
    outcome,
    points: hit ? hit.rank : 0,
    top10: q.answers,
    explanation: q.explanation,
  }
})

export const mockRoundScore = mockRound.reduce((sum, q) => sum + q.points, 0)

export function sampleFeedback(kind: string | null): FeedbackVM | null {
  switch (kind) {
    case 'hit':
      return { kind: 'hit', rank: 7, canonical: 'Nevada' }
    case 'outside':
      return { kind: 'outside', rank: 11, canonical: 'Michigan' }
    case 'miss':
      return { kind: 'miss' }
    case 'ambiguous':
      return { kind: 'ambiguous', input: 'New' }
    case 'empty':
      return { kind: 'empty' }
    case 'skipped':
      return { kind: 'skipped' }
    default:
      return null
  }
}

export type DailyState = 'fresh' | 'progress' | 'done'

export const dailyDate = '2026-12-07'
export const dailyScores: Record<Difficulty, number> = { easy: 41, medium: 28, hard: 15 }
export const dailyPatterns: Record<Difficulty, boolean[]> = {
  easy: [true, true, false, true, true, false],
  medium: [true, false, false, true, false, true],
  hard: [false, false, true, false, false, false],
}

export function dailyStateFrom(raw: string | null): DailyState {
  return raw === 'fresh' || raw === 'done' ? raw : 'progress'
}

export const mockStats = {
  roundsPlayed: 23,
  averageScore: '31.4',
  bestRound: '52 / 60',
  currentStreak: 5,
  longestStreak: 9,
  dailiesCompleted: 12,
  byDifficulty: [
    { label: 'Easy', average: 41.2 },
    { label: 'Medium', average: 31.6 },
    { label: 'Hard', average: 18.3 },
  ],
  bestCategories: [
    { label: 'Geography', average: 38.5 },
    { label: 'Film', average: 34.0 },
    { label: 'History', average: 31.2 },
  ],
}

import type { AnswerRecord, RoundResult } from '@t10/domain'

type Outcome = 'hit' | 'none' | 'extra' | 'ambiguous' | 'skipped' | 'unanswered'

function record(outcome: Outcome, i: number): AnswerRecord {
  const base = { questionId: `q${i}`, input: '', atMs: 1000 * (i + 1), skips: 0 }
  switch (outcome) {
    case 'hit':
      return {
        ...base,
        input: 'x',
        points: 5,
        result: {
          kind: 'ranked',
          rank: 5,
          entry: { canonical: 'x' },
          via: 'exact',
        } as AnswerRecord['result'],
      }
    case 'extra':
      return {
        ...base,
        input: 'x',
        points: 0,
        result: {
          kind: 'extra',
          rank: 11,
          entry: { canonical: 'x' },
          via: 'exact',
        } as AnswerRecord['result'],
      }
    case 'ambiguous':
      return { ...base, input: 'x', points: 0, result: { kind: 'ambiguous', candidates: [] } }
    case 'none':
      return { ...base, input: 'x', points: 0, result: { kind: 'none' } }
    case 'skipped':
      return { ...base, points: 0, result: { kind: 'skipped' } }
    case 'unanswered':
      return { ...base, points: 0, result: { kind: 'unanswered' } }
  }
}

export const T0 = Date.UTC(2026, 11, 8, 12, 0, 0)

export function makeResult(
  outcomes: readonly Outcome[] = ['hit', 'hit', 'hit', 'hit', 'hit', 'hit'],
  over: Partial<RoundResult> = {},
): RoundResult {
  const records = outcomes.map(record)
  return {
    roundId: 'unl-medium',
    mode: 'unlimited',
    difficulty: 'medium',
    timing: 'timed',
    durationMs: 90_000,
    startedAt: T0,
    finishedAt: T0 + 72_000,
    endReason: 'completed',
    score: records.reduce((s, r) => s + r.points, 0),
    maxScore: 60,
    questionIds: records.map((r) => r.questionId),
    records,
    ...over,
  }
}

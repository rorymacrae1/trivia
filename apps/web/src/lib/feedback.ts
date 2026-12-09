import type { AnswerRecord } from '@t10/domain'

export type FeedbackVM = { q?: number } & (
  | { kind: 'hit'; rank: number; canonical: string }
  | { kind: 'outside'; rank: number; canonical: string }
  | { kind: 'miss' }
  | { kind: 'ambiguous'; input: string }
  | { kind: 'empty' }
  | { kind: 'skipped' }
)

/** Null for unanswered records: there is nothing to say about a question the player never reached. */
export function feedbackFor(rec: AnswerRecord, q?: number): FeedbackVM | null {
  const r = rec.result
  switch (r.kind) {
    case 'ranked':
      return { kind: 'hit', rank: r.rank, canonical: r.entry.canonical, q }
    case 'extra':
      return { kind: 'outside', rank: r.rank, canonical: r.entry.canonical, q }
    case 'none':
      return { kind: 'miss', q }
    case 'ambiguous':
      return { kind: 'ambiguous', input: rec.input, q }
    case 'skipped':
      return { kind: 'skipped', q }
    case 'unanswered':
      return null
  }
}

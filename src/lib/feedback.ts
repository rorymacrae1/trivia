import type { AnswerRecord } from '../domain'

export type FeedbackVM =
  | { kind: 'hit'; rank: number; canonical: string }
  | { kind: 'outside'; rank: number; canonical: string }
  | { kind: 'miss' }
  | { kind: 'ambiguous'; input: string }
  | { kind: 'empty' }
  | { kind: 'skipped' }

/** Null for unanswered records: there is nothing to say about a question the player never reached. */
export function feedbackFor(rec: AnswerRecord): FeedbackVM | null {
  const r = rec.result
  switch (r.kind) {
    case 'ranked':
      return { kind: 'hit', rank: r.rank, canonical: r.entry.canonical }
    case 'extra':
      return { kind: 'outside', rank: r.rank, canonical: r.entry.canonical }
    case 'none':
      return { kind: 'miss' }
    case 'ambiguous':
      return { kind: 'ambiguous', input: rec.input }
    case 'skipped':
      return { kind: 'skipped' }
    case 'unanswered':
      return null
  }
}

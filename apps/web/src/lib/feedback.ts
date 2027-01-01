import { isToldApartByYear, type AnswerRecord, type AnswerResult } from '@t10/domain'

export type FeedbackVM = { q?: number } & (
  | { kind: 'hit'; rank: number; canonical: string; note?: string }
  | { kind: 'outside'; rank: number; canonical: string; lost?: number }
  | { kind: 'miss'; lost?: number }
  | { kind: 'ambiguous'; input: string }
  | { kind: 'empty' }
  /** Not scored yet (ADR-0033): `suggested` is in the box to confirm, `vague` needs another word. */
  | { kind: 'suggested'; text: string }
  | { kind: 'vague'; input: string }
  /** The answer this question has already shown (ADR-0055). */
  | { kind: 'revealed'; text: string }
  | { kind: 'skipped' }
)

/**
 * Which answer a title that several share counted as, and how to name the other (ADR-0025). Only for a scoring
 * answer: during play the server doesn't name one outside the Top 10.
 */
export function sharedTitleNote(result: AnswerResult): string | undefined {
  if (result.kind !== 'ranked' || result.via !== 'shared') return undefined
  const { canonical } = result.entry
  const how = isToldApartByYear(canonical) ? 'Add the year' : 'Be more specific'
  return `Counted as ${canonical}. ${how} to pick the other.`
}

/** Null for unanswered records: there is nothing to say about a question the player never reached. */
export function feedbackFor(rec: AnswerRecord, q?: number): FeedbackVM | null {
  const r = rec.result
  switch (r.kind) {
    case 'ranked':
      return {
        kind: 'hit',
        rank: r.rank,
        canonical: r.entry.canonical,
        note: sharedTitleNote(r),
        q,
      }
    case 'extra':
      return { kind: 'outside', rank: r.rank, canonical: r.entry.canonical, lost: rec.lost, q }
    case 'none':
      return { kind: 'miss', lost: rec.lost, q }
    case 'ambiguous':
      return { kind: 'ambiguous', input: rec.input, q }
    case 'skipped':
      return { kind: 'skipped', q }
    case 'unanswered':
      return null
  }
}

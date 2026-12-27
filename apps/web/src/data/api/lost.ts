import type { Feedback } from '@t10/contracts'

/** What a miss on Hard cost, for an answer record (ADR-0035). Empty when it cost nothing. */
export function lostOf(feedback: Feedback | null): { lost?: number } {
  return feedback && 'lost' in feedback && feedback.lost ? { lost: feedback.lost } : {}
}

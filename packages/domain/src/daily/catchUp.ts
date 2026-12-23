import { addDays } from '../dateKey'

/** How many past Dailies a player can still catch up on (ADR-0029). */
export const CATCH_UP_DAYS = 3

/** The past days open for catch-up on `today` (London), newest first. Never today itself. */
export function catchUpDates(today: string): string[] {
  return Array.from({ length: CATCH_UP_DAYS }, (_, i) => addDays(today, -(i + 1)))
}

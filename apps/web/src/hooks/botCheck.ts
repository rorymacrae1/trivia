import { ApiError } from '../data/api/client'

/** Shown wherever the bot check (ADR-0024 §2) stops a player. */
export const BOT_CHECK_FAILED =
  "We couldn't check that you're not a bot. Check your connection, turn off any ad or script blocker for this site, then try again."

export const isBotCheckFailure = (e: unknown): boolean =>
  e instanceof ApiError && e.type === 'bot_check_required'

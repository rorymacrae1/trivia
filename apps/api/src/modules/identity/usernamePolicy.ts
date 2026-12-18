// ADR-0009 §1: edited usernames pass a reserved-word check and a blocklist. Minimal starter lists; the
// curated lists (staff names, wider profanity coverage) are an editorial follow-up.
const RESERVED = new Set([
  'admin',
  'administrator',
  'mod',
  'moderator',
  'staff',
  'support',
  'help',
  'official',
  'system',
  'root',
  'top10',
  'top10trivia',
  'toptentrivia',
  'toptrivia',
  'trivia',
  'null',
  'undefined',
  'anonymous',
  'guest',
])
// Substring match, so keep entries that rarely occur inside innocent words.
const BLOCKED_SUBSTRINGS = ['fuck', 'shit', 'cunt', 'bitch', 'wank', 'twat', 'nazi', 'hitler']
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' }

const fold = (s: string) => s.replace(/[013457]/g, (d) => LEET[d] ?? d)

/** True when the username is reserved or contains a blocked word. Length and charset are checked by the contract. */
export function isUsernameDisallowed(username: string): boolean {
  const lower = username.toLowerCase().replaceAll('_', '')
  const base = lower.replace(/\d+$/, '')
  if ([lower, base, fold(base)].some((v) => RESERVED.has(v))) return true
  const folded = fold(lower)
  return BLOCKED_SUBSTRINGS.some((w) => lower.includes(w) || folded.includes(w))
}

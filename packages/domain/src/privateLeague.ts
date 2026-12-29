/** Private leagues (ADR-0040): one table for people who were given the invite. Nobody moves up or down. */

/** Players in one private league. */
export const PRIVATE_LEAGUE_SIZE = 30
/** Private leagues one player can be in at once. */
export const PRIVATE_LEAGUES_PER_PLAYER = 10

/** No vowels, so a code never spells a word, and nothing that reads as something else (0/O, 1/I/L, 5/S). */
export const INVITE_ALPHABET = '2346789BCDFGHJKMNPQRTVWXZ'
export const INVITE_LENGTH = 8

/** A code as typed or pasted, in its stored form; null when it can't be one. Case, spaces and dashes don't matter. */
export function parseInviteCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '')
  return code.length === INVITE_LENGTH && [...code].every((c) => INVITE_ALPHABET.includes(c))
    ? code
    : null
}

/** In two halves, which are easier to read out. */
export const formatInviteCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`

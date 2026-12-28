/**
 * What may be hidden in text a stranger typed (ADR-0038 §3): control characters, invisible and direction-changing
 * ones, private-use ones, and variation selectors, which can all carry words a person reading the report can't see.
 */
const HIDDEN = /[\p{Cf}\p{Co}\p{Cs}\p{Cn}\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]|(?!\n)\p{Cc}/gu
/** Anything with a scheme, `www.`, or a host followed by a path. */
const LINK =
  /\b(?:[a-z][a-z0-9+.-]*:\/\/|(?:javascript|data|mailto):|www\.)\S+|\b[\w-]+(?:\.[\w-]+)+\/\S+/gi
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g

/** Plain, visible text with no links or email addresses, at most `max` characters. May be empty. */
export function cleanText(text: string, max: number): string {
  const plain = text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(HIDDEN, '')
    .replace(LINK, '[link removed]')
    .replace(EMAIL, '[email removed]')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  // By code point, as Postgres counts: a cut never leaves half a character.
  return Array.from(plain).slice(0, max).join('').trim()
}

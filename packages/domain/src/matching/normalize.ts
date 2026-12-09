const TOKEN_MAP: Readonly<Record<string, string>> = { st: 'saint', mt: 'mount', ft: 'fort' }
const ARTICLES = new Set(['the', 'a', 'an'])

/** ADR-0002 normalisation, applied to input, canonicals and aliases alike. */
export function normalize(input: string): string {
  const folded = input
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[-_/.]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
  let tokens = folded.split(/\s+/).filter(Boolean)
  if (tokens.length > 1 && ARTICLES.has(tokens[0] ?? '')) tokens = tokens.slice(1)
  return tokens.map((t) => TOKEN_MAP[t] ?? t).join(' ')
}

export function compactKey(normalized: string): string {
  return normalized.replace(/ /g, '')
}

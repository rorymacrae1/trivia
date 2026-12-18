import { createHash } from 'node:crypto'
import type { Question } from '@t10/domain'

/** JSON with sorted keys and `undefined` dropped, so the hash is independent of authoring order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** The ADR-0001 versioned fields: prompt, rank hint, ranking, answers, extras and aliases. */
export function versionedFields(q: Question) {
  return {
    prompt: q.prompt,
    rankHint: q.rankHint,
    ranking: q.ranking,
    answers: [...q.answers, ...q.extraAnswers]
      .map((a) => ({
        rank: a.rank,
        canonical: a.canonical,
        value: a.value,
        fuzzy: a.fuzzy,
        aliases: [...a.aliases].sort(),
      }))
      .sort((a, b) => a.rank - b.rank),
  }
}

export function contentHash(q: Question): Buffer {
  return createHash('sha256')
    .update(canonicalJson(versionedFields(q)))
    .digest()
}

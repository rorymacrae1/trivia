/** What the database import refuses to change on a published `(id, contentVersion)` (ADR-0001, ADR-0011). */
export interface VersionedQuestion {
  id: string
  contentVersion: number
  contentType: string
  prompt: string
  rankHint: string
  ranking: unknown
  answers: readonly VersionedAnswer[]
  extraAnswers: readonly VersionedAnswer[]
}

interface VersionedAnswer {
  rank: number
  canonical: string
  value?: string
  fuzzy?: string
  aliases: readonly string[]
}

const sortKeys = (_key: string, value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : value

/** Mirrors `versionedFields` in `apps/api/src/modules/content/hash.ts`, which this package may not import. */
const versioned = (q: VersionedQuestion) =>
  JSON.stringify(
    {
      prompt: q.prompt,
      rankHint: q.rankHint,
      ranking: q.ranking,
      answers: [...q.answers, ...q.extraAnswers]
        .map((a) => ({ ...a, aliases: [...a.aliases].sort() }))
        .sort((a, b) => a.rank - b.rank),
    },
    sortKeys,
  )

/** Changes from `previous` to `current` that the import would refuse, one line each. */
export function versionProblems(
  previous: readonly VersionedQuestion[],
  current: readonly VersionedQuestion[],
): string[] {
  const now = new Map(current.map((q) => [q.id, q]))
  return previous.flatMap((before) => {
    const after = now.get(before.id)
    if (!after) return [`${before.id}: removed; set approvalStatus to retired instead`]
    if (after.contentType !== before.contentType) return [`${before.id}: contentType can't change`]
    if (after.contentVersion < before.contentVersion)
      return [
        `${before.id}: contentVersion went from ${before.contentVersion} to ${after.contentVersion}`,
      ]
    if (after.contentVersion === before.contentVersion && versioned(after) !== versioned(before))
      return [
        `${before.id}: content changed without bumping contentVersion (still ${after.contentVersion})`,
      ]
    return []
  })
}

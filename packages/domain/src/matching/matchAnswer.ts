import type { ExtraAnswer, Question, RankedAnswer } from '../question'
import { compactKey, normalize } from './normalize'
import { osaDistance } from './osa'
import { titleOf } from './sharedTitle'

/** `shared`: the typed title fits several entries, and this is the lowest-scoring one (ADR-0025). */
export type MatchVia = 'exact' | 'alias' | 'fuzzy' | 'shared'

export type MatchResult =
  | { kind: 'ranked'; rank: number; entry: RankedAnswer; via: MatchVia }
  | { kind: 'extra'; rank: number; entry: ExtraAnswer; via: MatchVia }
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'none' }

interface Key {
  norm: string
  compact: string
  alias: boolean
}

interface Candidate {
  entry: RankedAnswer | ExtraAnswer
  ranked: boolean
  keys: Key[]
}

/** A title that several entries have, apart from what follows it in brackets (ADR-0025). */
interface SharedTitle {
  key: Key
  members: Candidate[]
}

const MIN_FUZZY_INPUT = 4
/** Largest bound (2) + 1; enough to test "next-closest is at least 2 edits further". */
const DISTANCE_CAP = 3

function maxEdits(shorterLength: number): number {
  if (shorterLength <= 4) return 0
  return shorterLength <= 8 ? 1 : 2
}

const ROMAN = /^(?=[ivxlcdm])m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/

/** Digit runs plus a trailing Roman numeral token, so "Annapurna II" never fuzzy-matches "Annapurna I". */
export function numericSignature(s: string): string {
  const runs = (s.match(/\d+/g) ?? []).join(',')
  const tokens = s.split(/\s+/)
  const last = tokens.length > 1 ? tokens[tokens.length - 1] : undefined
  return last && ROMAN.test(last) ? `${runs}|${last}` : runs
}

function buildCandidates(question: Question): Candidate[] {
  const toKey = (raw: string, alias: boolean): Key => {
    const norm = normalize(raw)
    return { norm, compact: compactKey(norm), alias }
  }
  const make = (entry: RankedAnswer | ExtraAnswer, ranked: boolean): Candidate => ({
    entry,
    ranked,
    keys: [toKey(entry.canonical, false), ...entry.aliases.map((a) => toKey(a, true))].filter(
      (k) => k.norm.length > 0,
    ),
  })
  return [
    ...question.answers.map((a) => make(a, true)),
    ...question.extraAnswers.map((a) => make(a, false)),
  ]
}

function sharedTitles(candidates: readonly Candidate[]): SharedTitle[] {
  const byTitle = new Map<string, SharedTitle>()
  for (const c of candidates) {
    const norm = normalize(titleOf(c.entry.canonical))
    if (!norm) continue
    const compact = compactKey(norm)
    const title = byTitle.get(compact)
    if (title) title.members.push(c)
    else byTitle.set(compact, { key: { norm, compact, alias: false }, members: [c] })
  }
  return [...byTitle.values()].filter((t) => t.members.length > 1)
}

/** Position N scores N and an extra scores 0, so the lowest rank is the lowest score that still scores. */
function lowestScoring({ members }: SharedTitle): MatchResult {
  return toResult(
    members.reduce((low, c) => (c.entry.rank < low.entry.rank ? c : low)),
    'shared',
  )
}

function toResult(c: Candidate, via: MatchVia): MatchResult {
  return c.ranked
    ? { kind: 'ranked', rank: c.entry.rank, entry: c.entry as RankedAnswer, via }
    : { kind: 'extra', rank: c.entry.rank, entry: c.entry as ExtraAnswer, via }
}

export function matchAnswer(input: string, question: Question): MatchResult {
  const norm = normalize(input)
  if (!norm) return { kind: 'none' }
  const compact = compactKey(norm)
  const candidates = buildCandidates(question)

  // Exact tier.
  const exact = candidates.flatMap((c) => {
    const key = c.keys.find((k) => k.norm === norm || k.compact === compact)
    return key ? [{ c, key }] : []
  })
  if (exact.length > 1)
    return { kind: 'ambiguous', candidates: exact.map((x) => x.c.entry.canonical) }
  const only = exact[0]
  if (only) return toResult(only.c, only.key.alias ? 'alias' : 'exact')

  const titles = sharedTitles(candidates)
  const title = titles.find((t) => t.key.compact === compact)
  if (title) return lowestScoring(title)

  // Fuzzy tier.
  if (norm.length < MIN_FUZZY_INPUT || /^[\d\s]+$/.test(norm)) return { kind: 'none' }
  const inputDigits = numericSignature(norm)

  const distances = (keys: readonly Key[]) => {
    let bestAny = Infinity
    let bestInBound = Infinity
    for (const k of keys) {
      if (k.norm[0] !== norm[0] || numericSignature(k.norm) !== inputDigits) continue
      const d = osaDistance(norm, k.norm, DISTANCE_CAP)
      if (d < bestAny) bestAny = d
      if (d <= maxEdits(Math.min(norm.length, k.norm.length)) && d < bestInBound) bestInBound = d
    }
    return { bestAny, bestInBound }
  }
  const scored = candidates.map((c) => ({ c, ...distances(c.keys) }))
  const scoredTitles = titles.map((t) => ({ t, ...distances([t.key]) }))

  const hits = scored.filter((s) => s.bestInBound !== Infinity)
  if (hits.length > 1)
    return { kind: 'ambiguous', candidates: hits.map((h) => h.c.entry.canonical) }

  const hit = hits[0]
  if (hit) {
    if (hit.c.entry.fuzzy === 'off') return { kind: 'none' }
    const runnerUp = Math.min(
      ...scored.filter((s) => s !== hit).map((s) => s.bestAny),
      ...scoredTitles.filter((s) => !s.t.members.includes(hit.c)).map((s) => s.bestAny),
    )
    return runnerUp < hit.bestInBound + 2 ? { kind: 'none' } : toResult(hit.c, 'fuzzy')
  }

  // No single entry is in range: a typo of a shared title, under the same guards.
  const near = scoredTitles.filter((s) => s.bestInBound !== Infinity)
  const nearTitle = near[0]
  if (!nearTitle || near.length > 1) return { kind: 'none' }
  const { members } = nearTitle.t
  if (members.some((c) => c.entry.fuzzy === 'off')) return { kind: 'none' }
  const runnerUp = Math.min(
    ...scored.filter((s) => !members.includes(s.c)).map((s) => s.bestAny),
    ...scoredTitles.filter((s) => s !== nearTitle).map((s) => s.bestAny),
  )
  return runnerUp < nearTitle.bestInBound + 2 ? { kind: 'none' } : lowestScoring(nearTitle.t)
}

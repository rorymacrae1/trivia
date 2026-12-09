import type { Question } from './question'

export const MAX_PROMPT_LENGTH = 110

const YEAR = /\b(1[5-9]|20)\d{2}\b/

export interface QualityItem {
  n: number
  label: string
  kind: 'auto' | 'human'
  pass: boolean
  detail?: string
}

/** Numeric part of a displayed value like "≈665,400 sq mi" or "$2.92B"; null if absent or era-dated. */
export function numericValue(value: string | undefined): number | null {
  if (!value || /\b(BC|AD)\b/.test(value)) return null
  const m = /\d[\d,]*(?:\.\d+)?/.exec(value)
  if (!m) return null
  const n = Number(m[0].replaceAll(',', ''))
  return Number.isNaN(n) ? null : n
}

/** Ranks 1..11 sharing the same displayed value (a tie at the top-10 boundary is a tie). */
export function findTies(q: Question): string[] {
  const all = [...q.answers, ...q.extraAnswers].filter((a) => a.rank <= 11)
  const byValue = new Map<number, string[]>()
  for (const a of all) {
    const n = numericValue(a.value)
    if (n === null) continue
    byValue.set(n, [...(byValue.get(n) ?? []), a.canonical])
  }
  return [...byValue.values()].filter((names) => names.length > 1).map((names) => names.join(' = '))
}

/** Top-10 answers that likely have common variants but list no alias. */
export function answersMissingAliases(q: Question): string[] {
  return q.answers
    .filter((a) => a.aliases.length === 0 && /[\s\d.'’&-]/.test(a.canonical))
    .map((a) => a.canonical)
}

export function scoreQuestion(q: Question): QualityItem[] {
  const { metric, methodology, rankingEffectiveDate } = q.ranking
  const base = (metric.split('(')[0] ?? metric).trim().toLowerCase()
  const ties = findTies(q)
  const missing = answersMissingAliases(q)
  const c = q.checklist
  const auto = (n: number, label: string, pass: boolean, detail?: string): QualityItem => ({
    n,
    label,
    kind: 'auto',
    pass,
    detail,
  })
  const human = (n: number, label: string, pass: boolean): QualityItem => ({
    n,
    label,
    kind: 'human',
    pass,
  })
  return [
    human(1, 'Clear and unambiguous', c.clearAndUnambiguous),
    auto(
      2,
      'Defined methodology',
      methodology.toLowerCase().includes(base) && YEAR.test(methodology),
    ),
    human(3, 'Answers independently verified', c.answersVerified),
    auto(
      4,
      'Primary sources recorded',
      q.sources.length >= 1 && q.sources.every((s) => s.sourceRetrievedOn.trim() !== ''),
    ),
    auto(5, 'Ranking date documented', YEAR.test(rankingEffectiveDate)),
    auto(6, 'Aliases covered', missing.length === 0, missing.join(', ')),
    auto(7, 'No ties', ties.length === 0, ties.join('; ')),
    human(8, 'Fits difficulty', c.difficultyAppropriate),
    auto(9, 'Fits gameplay time', q.prompt.length <= MAX_PROMPT_LENGTH, `${q.prompt.length} chars`),
    human(10, 'Interesting reveal', c.interestingReveal),
  ]
}

export const scoreOf = (items: QualityItem[]): number => items.filter((i) => i.pass).length

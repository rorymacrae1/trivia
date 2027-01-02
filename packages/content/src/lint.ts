import { compactKey, matchAnswer, normalize, titleOf, type Question } from '@t10/domain'
import { MAX_PROMPT_LENGTH, findTies, scoreQuestion } from '@t10/domain/quality'
import { numericSignature } from '@t10/domain/matching/matchAnswer'
import { osaDistance } from '@t10/domain/matching/osa'

/**
 * The bank's content rules for ONE question (ADR-0001 addendum, product rule), shared by the editorial pipeline
 * (`content:verify`, ADR-0014 V1 and V3) and checked over the whole seed in test/lint.test.ts.
 * `content` = V1 (what the question says); `matching` = V3 (how the matcher treats its answers).
 */
export interface LintFinding {
  group: 'content' | 'matching'
  rule: string
  message: string
}

// Rankings by date, order or chronology are not allowed (docs/adr/0001, product rule).
const CHRONOLOGY =
  /\b(release date|date of|dates? (first )?(inaugurated|released|elected)|year of|years? hosted|chronolog\w*|in order of (date|year|release|accession)|took office|taking office|accession|inaugurat\w*|start of (term|reign)|the later\b|ordinal|first \d+|numbered \d+)/i
const DATE_RANGE_PROMPT = /\b(1[5-9]|20)\d{2}\s*(to|-|–|—)\s*(1[5-9]|20)\d{2}\b/i
const YEAR = /\b(1[5-9]|20)\d{2}\b/
const RANK_HINT = /^Ranked by [^,]+, [a-z][a-z -]* first\. #10 scores 10\.$/
const metricBase = (metric: string) => (metric.split('(')[0] ?? metric).trim().toLowerCase()
/**
 * Questions the owner allowed to rank equal values, because their methodology settles every tie with a second
 * measure (ADR-0001, "Ties in source data"). Add one only when the owner asks for it.
 */
export const TIES_SETTLED = new Set([
  'nature-smallest-dog-breeds-by-weight',
  'nature-longest-snakes',
  'sport-countries-hosted-most-olympics',
  'sport-countries-most-mens-olympic-100m-medals',
  'film-oscars-most-nominations-best-actor',
  'film-oscars-most-nominations-best-actress',
  'film-oscars-most-nominations-best-supporting-actor',
  'film-oscars-most-nominations-best-supporting-actress',
  'film-oscars-most-nominations-best-director',
  'film-oscars-most-nominations-best-original-score',
  'film-oscars-most-nominations-best-international-film',
  'sport-top-goalscorers-england-men',
  'sport-top-goalscorers-france-men',
  'sport-top-goalscorers-germany-men',
  'sport-top-goalscorers-brazil-men',
  'sport-top-goalscorers-argentina-men',
])
/**
 * Questions with fewer than three near misses, because the whole pool is smaller than 13, such as the 12 teams that play men's Tests.
 * The owner also allows pools of exactly ten, with no near misses at all (2027-01-02).
 */
export const SMALL_POOLS = new Set([
  'sport-mens-test-cricket-ranking-2026',
  'sci-first-ten-months-of-the-year',
  'art-first-ten-chinese-zodiac-animals',
  'music-first-ten-gifts-twelve-days-of-christmas',
  'geo-largest-countries-on-the-danube',
  'geo-largest-countries-bordering-brazil',
  'hist-first-ten-churchill-we-shall-fight',
])
/**
 * Questions the owner asked to rank by date order, against the usual rule (ADR-0001, "what counts as a Top 10").
 * Add one only when the owner asks for it.
 */
export const DATE_ORDER_ALLOWED = new Set([
  'film-first-ten-official-james-bond-films',
  'hist-first-ten-presidents-of-the-usa',
  'sci-first-ten-months-of-the-year',
  'art-first-ten-chinese-zodiac-animals',
  'music-first-ten-gifts-twelve-days-of-christmas',
  'geo-first-ten-countries-pan-american-highway',
  'lit-first-ten-foods-very-hungry-caterpillar',
  'music-first-ten-different-words-bohemian-rhapsody',
  'film-first-ten-disney-animated-films',
  'film-first-ten-pixar-films',
  'hist-first-ten-churchill-we-shall-fight',
])
const maxEdits = (n: number) => (n <= 4 ? 0 : n <= 8 ? 1 : 2)

/**
 * The title an answer may share with another, however the difference is written: "(1994)", "[1994]", ", 1994",
 * "1994" at either end. Normalised; the full name when nothing else is left.
 */
function looseTitle(canonical: string): string {
  const bare = titleOf(canonical).replace(/\s*\[[^[\]]*\]\s*$/, '')
  const year = String.raw`(?:1[5-9]|20)\d{2}`
  const title = normalize(bare)
    .replace(new RegExp(` ${year}$`), '')
    .replace(new RegExp(`^${year} `), '')
  return normalize(title) || normalize(canonical)
}

export function lintQuestion(q: Question): LintFinding[] {
  const out: LintFinding[] = []
  const content = (rule: string, message: string) => out.push({ group: 'content', rule, message })
  const matching = (rule: string, message: string) => out.push({ group: 'matching', rule, message })
  const { metric, methodology, rankingEffectiveDate } = q.ranking

  if (q.extraAnswers.some((a) => a.rank <= 10))
    content('extras-rank', 'extra answers must rank above 10')
  if (q.prompt.trim().length <= 5) content('prompt-empty', 'prompt is empty or too short')
  if (methodology.trim() === '' || metric.trim() === '')
    content('ranking-empty', 'metric and methodology are required')
  if (/\bin order\b|first 10\b.*\border\b/i.test(q.prompt))
    content('ordered-list', 'asks for an ordered list, not a single answer')
  if (
    (/\bfirst \d+\b/i.test(q.prompt) && !DATE_ORDER_ALLOWED.has(q.id)) ||
    DATE_RANGE_PROMPT.test(q.prompt)
  ) {
    content('first-n-or-range', 'is a "first N" set or a date-range question')
  }
  if (q.rankHint.length === 0 || q.rankHint.length > 90 || !RANK_HINT.test(q.rankHint)) {
    content(
      'rank-hint',
      'rankHint must read "Ranked by <metric>, <direction> first. #10 scores 10." (≤ 90 chars)',
    )
  }
  if (
    CHRONOLOGY.test(metric) ||
    /^(date|year|number|order)\b/i.test(metric) ||
    CHRONOLOGY.test(methodology) ||
    CHRONOLOGY.test(q.rankHint)
  ) {
    content('chronology', 'ranks by chronology or date order, not a measured metric')
  }
  if (!methodology.toLowerCase().includes(metricBase(metric)))
    content('methodology-metric', 'methodology must name the metric')
  if (!YEAR.test(methodology)) content('methodology-year', 'methodology must name a year')
  if (q.extraAnswers.length < 3 && !SMALL_POOLS.has(q.id))
    content('extras-count', 'needs at least 3 extra answers beyond rank 10')
  if (q.contentType === 'data-dependent') {
    if (!YEAR.test(rankingEffectiveDate))
      content('effective-date', 'data-dependent content needs a dated rankingEffectiveDate')
    if (q.sources.length < 1 || q.sources.some((s) => s.sourceRetrievedOn.trim() === '')) {
      content('data-sources', 'data-dependent content needs dated sources')
    }
  }
  for (const item of scoreQuestion(q)) {
    // 2, 4, 5 are covered above or here; 6 is a warning (V10); 7 and 9 are checked below.
    if (item.kind === 'auto' && [4, 5].includes(item.n) && !item.pass)
      content(`quality-${item.n}`, item.label)
  }
  const ties = findTies(q)
  if (ties.length > 0 && !TIES_SETTLED.has(q.id))
    content('ties', `tied values across ranks 1 to 11: ${ties.join('; ')}`)
  if (q.prompt.length > MAX_PROMPT_LENGTH)
    content('prompt-length', `prompt is ${q.prompt.length} chars (max ${MAX_PROMPT_LENGTH})`)
  if (
    q.verification.approvalStatus === 'verified' &&
    (!q.checklist.answersVerified || q.sources.length < 1)
  ) {
    content('verified-needs-evidence', 'verified requires answersVerified and a source')
  }

  // Values must agree with the stated order.
  const nums = [...q.answers, ...q.extraAnswers]
    .toSorted((a, b) => a.rank - b.rank)
    .map((a) =>
      a.value && !/\b(BC|AD)\b|\(/.test(a.value) ? Number(a.value.replace(/[^\d.-]/g, '')) : null,
    )
  if (!nums.some((n) => n === null || Number.isNaN(n))) {
    const values = nums as number[]
    for (let i = 1; i < values.length; i++) {
      const prev = values[i - 1] as number
      const cur = values[i] as number
      if (!(q.ranking.order === 'desc' ? prev >= cur : prev <= cur)) {
        content('value-order', `values disagree with the ${q.ranking.order} order at rank ${i + 1}`)
        break
      }
    }
  }

  // V3: matcher behaviour.
  const entries = [...q.answers, ...q.extraAnswers].map((a) => ({
    rank: a.rank,
    canonical: a.canonical,
    fuzzy: a.fuzzy,
    keys: [a.canonical, ...a.aliases].map(normalize).filter(Boolean),
  }))
  const owner = new Map<string, string>()
  for (const e of entries) {
    for (const key of new Set(e.keys.flatMap((k) => [k, compactKey(k)]))) {
      const other = owner.get(key)
      if (other !== undefined && other !== e.canonical)
        matching('collision', `"${key}" belongs to ${other} and ${e.canonical}`)
      owner.set(key, e.canonical)
    }
  }
  // ADR-0025: a typed title that fits several answers must count as one of them, and say which.
  for (const title of new Set(entries.map((e) => looseTitle(e.canonical)))) {
    const sharing = entries.filter((e) => looseTitle(e.canonical) === title)
    if (sharing.length < 2 || sharing.some((e) => normalize(e.canonical) === title)) continue
    const r = matchAnswer(title, q)
    if ((r.kind === 'ranked' || r.kind === 'extra') && r.via === 'shared') continue
    matching(
      'shared-title',
      `"${title}" fits ${sharing.map((e) => e.canonical).join(' and ')}: write each as "Title (year)" or "Title (what differs)", with the plain title as nobody's alias`,
    )
  }
  entries.forEach((a, i) => {
    entries.slice(i + 1).forEach((b) => {
      if (a.fuzzy === 'off' || b.fuzzy === 'off') return
      for (const ka of a.keys) {
        for (const kb of b.keys) {
          if (ka[0] !== kb[0] || numericSignature(ka) !== numericSignature(kb)) continue
          const bound = maxEdits(Math.min(ka.length, kb.length))
          if (bound > 0 && osaDistance(ka, kb, bound) <= bound) {
            matching(
              'confusable',
              `${a.canonical} (${ka}) is within fuzzy range of ${b.canonical} (${kb})`,
            )
          }
        }
      }
    })
  })
  for (const a of [...q.answers, ...q.extraAnswers]) {
    for (const text of [a.canonical, ...a.aliases]) {
      const r = matchAnswer(text, q)
      const ok = (r.kind === 'ranked' || r.kind === 'extra') && r.rank === a.rank
      if (!ok) matching('self-match', `"${text}" should score rank ${a.rank} but gives ${r.kind}`)
    }
  }
  for (const text of q.matchingFixtures?.accept ?? []) {
    if (!/ranked|extra/.test(matchAnswer(text, q).kind))
      matching('fixture-accept', `fixture "${text}" should be accepted`)
  }
  for (const text of q.matchingFixtures?.reject ?? []) {
    if (matchAnswer(text, q).kind === 'ranked')
      matching('fixture-reject', `fixture "${text}" should be rejected`)
  }
  return out
}

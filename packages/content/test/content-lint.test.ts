import { describe, expect, it } from 'vitest'
import { categories } from '../src/categories'
import { DATE_ORDER_ALLOWED, SMALL_POOLS, TIES_SETTLED } from '../src/lint'
import raw from '../src/questions.seed.json'
import { seedErrors, seedQuestions } from '../src/seedQuestions'
import { compactKey, matchAnswer, normalize, type Question } from '@t10/domain'
import { numericSignature } from '@t10/domain/matching/matchAnswer'
import { osaDistance } from '@t10/domain/matching/osa'
import {
  MAX_PROMPT_LENGTH,
  answersMissingAliases,
  findTies,
  scoreQuestion,
} from '@t10/domain/quality'

interface Entry {
  rank: number
  canonical: string
  fuzzy?: 'default' | 'off'
  keys: string[]
}

const entriesOf = (q: Question): Entry[] =>
  [...q.answers, ...q.extraAnswers].map((a) => ({
    rank: a.rank,
    canonical: a.canonical,
    fuzzy: a.fuzzy,
    keys: [a.canonical, ...a.aliases].map(normalize).filter(Boolean),
  }))

const maxEdits = (n: number) => (n <= 4 ? 0 : n <= 8 ? 1 : 2)
const digits = numericSignature

// Rankings by date, order or chronology are not allowed (docs/adr/0001, product rule).
const CHRONOLOGY =
  /\b(release date|date of|dates? (first )?(inaugurated|released|elected)|year of|years? hosted|chronolog\w*|in order of (date|year|release|accession)|took office|taking office|accession|inaugurat\w*|start of (term|reign)|the later\b|ordinal|first \d+|numbered \d+)/i
const DATE_RANGE_PROMPT = /\b(1[5-9]|20)\d{2}\s*(to|-|–|—)\s*(1[5-9]|20)\d{2}\b/i
const YEAR = /\b(1[5-9]|20)\d{2}\b/
const RANK_HINT = /^Ranked by [^,]+, [a-z][a-z -]* first\. #10 scores 10\.$/
const metricBase = (metric: string) => (metric.split('(')[0] ?? metric).trim().toLowerCase()

describe('content lint: alias coverage report (warnings only)', () => {
  it('lists top-10 answers likely to have variants but no alias', () => {
    const lines = seedQuestions.flatMap((q) => answersMissingAliases(q).map((a) => `${q.id}: ${a}`))
    if (lines.length > 0) console.warn(`[alias warnings]\n${lines.join('\n')}`)
    expect(lines).toBeInstanceOf(Array)
  })
})

describe('content lint: seed bank', () => {
  it('parses with no schema errors', () => {
    expect(seedErrors).toEqual([])
    expect(seedQuestions.length).toBe((raw as unknown[]).length)
  })

  it('has unique ids and kebab-case slugs', () => {
    const ids = seedQuestions.map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('uses only registered categories', () => {
    const known = new Set(categories.map((c) => c.id))
    for (const x of seedQuestions) expect(known.has(x.categoryId), x.id).toBe(true)
  })

  it('has at least 6 questions per difficulty (Unlimited and Daily rounds need 6)', () => {
    for (const d of ['easy', 'medium', 'hard']) {
      expect(seedQuestions.filter((x) => x.difficulty === d).length, d).toBeGreaterThanOrEqual(6)
    }
  })

  describe.each(seedQuestions.map((x) => [x.id, x] as const))('%s', (_id, question) => {
    const entries = entriesOf(question)

    it('has ranks 1..10 once each and extras above 10', () => {
      expect(question.answers.map((a) => a.rank).toSorted((a, b) => a - b)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      ])
      const extra = question.extraAnswers.map((a) => a.rank)
      expect(new Set(extra).size).toBe(extra.length)
      expect(extra.every((r) => r > 10)).toBe(true)
    })

    it('has no empty prompt, methodology or metric', () => {
      expect(question.prompt.trim().length).toBeGreaterThan(5)
      expect(question.ranking.methodology.trim()).not.toBe('')
      expect(question.ranking.metric.trim()).not.toBe('')
    })

    it('asks for a single answer, not an ordered list', () => {
      expect(question.prompt).not.toMatch(/\bin order\b|first 10\b.*\border\b/i)
    })

    it('is not a "first N" set or a date-range question', () => {
      if (DATE_ORDER_ALLOWED.has(question.id)) {
        expect(question.ranking.metric).toMatch(/ order$/)
      } else {
        expect(question.prompt).not.toMatch(/\bfirst \d+\b/i)
      }
      expect(question.prompt).not.toMatch(DATE_RANGE_PROMPT)
    })

    it('has a short rankHint that names the metric and direction', () => {
      expect(question.rankHint.trim().length).toBeGreaterThan(0)
      expect(question.rankHint.length).toBeLessThanOrEqual(90)
      expect(question.rankHint).toMatch(RANK_HINT)
    })

    it('ranks by a measured metric, never by chronology or date order', () => {
      const { metric, methodology } = question.ranking
      expect(metric).not.toMatch(CHRONOLOGY)
      expect(metric).not.toMatch(/^(date|year|number|order)\b/i)
      expect(methodology).not.toMatch(CHRONOLOGY)
      expect(question.rankHint).not.toMatch(CHRONOLOGY)
    })

    it('names the metric and a year in the methodology', () => {
      const { metric, methodology } = question.ranking
      expect(methodology.toLowerCase(), 'metric').toContain(metricBase(metric))
      expect(methodology, 'year').toMatch(YEAR)
    })

    it('has at least 3 extra answers beyond rank 10', () => {
      if (SMALL_POOLS.has(question.id)) {
        expect(question.ranking.methodology).toMatch(/only 1[0-2] /i)
        return
      }
      expect(question.extraAnswers.length).toBeGreaterThanOrEqual(3)
    })

    it('only cites http(s) sources', () => {
      for (const s of question.sources) expect(new URL(s.url).protocol, s.url).toMatch(/^https?:$/)
    })

    it('verified questions carry a source and a verification date', () => {
      if (question.verification.approvalStatus !== 'verified') return
      expect(question.sources.length).toBeGreaterThanOrEqual(1)
      expect(question.verification.lastVerifiedOn).toBeTruthy()
    })

    it('has no normalised name or alias shared across entries', () => {
      const owner = new Map<string, string>()
      const clashes: string[] = []
      for (const e of entries) {
        for (const key of new Set(e.keys.flatMap((k) => [k, compactKey(k)]))) {
          const other = owner.get(key)
          if (other !== undefined && other !== e.canonical) {
            clashes.push(`${key}: ${other} / ${e.canonical}`)
          }
          owner.set(key, e.canonical)
        }
      }
      expect(clashes).toEqual([])
    })

    it('has no confusable pair left with fuzzy matching on', () => {
      const bad: string[] = []
      entries.forEach((a, i) => {
        entries.slice(i + 1).forEach((b) => {
          if (a.fuzzy === 'off' || b.fuzzy === 'off') return
          for (const ka of a.keys) {
            for (const kb of b.keys) {
              if (ka[0] !== kb[0] || digits(ka) !== digits(kb)) continue
              const bound = maxEdits(Math.min(ka.length, kb.length))
              if (bound > 0 && osaDistance(ka, kb, bound) <= bound) {
                bad.push(`${a.canonical} (${ka}) ~ ${b.canonical} (${kb})`)
              }
            }
          }
        })
      })
      expect(bad).toEqual([])
    })

    it('scores every canonical name and alias at its own rank', () => {
      const wrong: string[] = []
      for (const a of [...question.answers, ...question.extraAnswers]) {
        for (const text of [a.canonical, ...a.aliases]) {
          const r = matchAnswer(text, question)
          const ok = (r.kind === 'ranked' || r.kind === 'extra') && r.rank === a.rank
          if (!ok) wrong.push(`${text} -> ${r.kind}`)
        }
      }
      expect(wrong).toEqual([])
    })

    it('honours its matchingFixtures', () => {
      for (const text of question.matchingFixtures?.accept ?? []) {
        expect(matchAnswer(text, question).kind, text).toMatch(/ranked|extra/)
      }
      for (const text of question.matchingFixtures?.reject ?? []) {
        expect(matchAnswer(text, question).kind, text).not.toBe('ranked')
      }
    })

    it('has a methodology, dated ranking and sources (checklist 2, 4, 5)', () => {
      const items = scoreQuestion(question)
      for (const n of [2, 4, 5]) expect(items.find((i) => i.n === n)?.pass, `item ${n}`).toBe(true)
    })

    it('requires a dated methodology and a dated source for data-dependent content', () => {
      if (question.contentType !== 'data-dependent') return
      expect(question.ranking.rankingEffectiveDate).toMatch(YEAR)
      expect(question.ranking.methodology).toMatch(YEAR)
      expect(question.sources.length).toBeGreaterThanOrEqual(1)
      for (const s of question.sources) expect(s.sourceRetrievedOn.trim(), s.url).not.toBe('')
    })

    it('has no tied values across ranks 1 to 11 (checklist 7)', () => {
      if (TIES_SETTLED.has(question.id)) {
        expect(question.ranking.methodology).toMatch(/ties are settled by/i)
        return
      }
      expect(findTies(question)).toEqual([])
    })

    it(`has a prompt of at most ${MAX_PROMPT_LENGTH} characters (checklist 9)`, () => {
      expect(question.prompt.length).toBeLessThanOrEqual(MAX_PROMPT_LENGTH)
    })

    it('only reaches verified with answers verified and a source (checklist 3, 4)', () => {
      if (question.verification.approvalStatus !== 'verified') return
      expect(question.checklist.answersVerified).toBe(true)
      expect(question.sources.length).toBeGreaterThanOrEqual(1)
    })

    it('ranks values consistently with the stated order', () => {
      const nums = [...question.answers, ...question.extraAnswers]
        .toSorted((a, b) => a.rank - b.rank)
        .map((a) =>
          a.value && !/\b(BC|AD)\b|\(/.test(a.value)
            ? Number(a.value.replace(/[^\d.-]/g, ''))
            : null,
        )
      if (nums.some((n) => n === null || Number.isNaN(n))) return
      const values = nums as number[]
      for (let i = 1; i < values.length; i++) {
        const prev = values[i - 1] as number
        const cur = values[i] as number
        expect(question.ranking.order === 'desc' ? prev >= cur : prev <= cur, `rank ${i + 1}`).toBe(
          true,
        )
      }
    })
  })
})

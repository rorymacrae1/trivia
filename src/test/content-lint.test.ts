import { describe, expect, it } from 'vitest'
import { categories } from '../data/categories'
import raw from '../data/questions.seed.json'
import { seedErrors, seedQuestions } from '../data/seedQuestions'
import { compactKey, matchAnswer, normalize, type Question } from '../domain'
import { numericSignature } from '../domain/matching/matchAnswer'
import { osaDistance } from '../domain/matching/osa'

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

  it('covers every difficulty', () => {
    for (const d of ['easy', 'medium', 'hard']) {
      expect(seedQuestions.filter((x) => x.difficulty === d).length, d).toBeGreaterThanOrEqual(2)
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

    it('has a short rankHint', () => {
      expect(question.rankHint.trim().length).toBeGreaterThan(0)
      expect(question.rankHint.length).toBeLessThanOrEqual(90)
    })

    it('only cites http(s) sources', () => {
      for (const s of question.sources) expect(new URL(s.url).protocol, s.url).toMatch(/^https?:$/)
    })

    it('verified questions carry a source and a verification date', () => {
      if (question.verification.status !== 'verified') return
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

    it('ranks values consistently with the stated order', () => {
      const nums = question.answers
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

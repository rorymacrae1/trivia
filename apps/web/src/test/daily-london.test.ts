/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { roundBreakdown } from '@t10/domain/round/breakdown'
import type { AnswerRecord, AnswerResult, RoundResult } from '@t10/domain/round/types'
import dailyScheduleJson from '@t10/content/daily-schedule.json'
import { seedQuestions } from '../data/seedQuestions'
import {
  addDays,
  assertAppendOnly,
  computeDailyStats,
  dailyKeyFromInstant,
  emptySchedule,
  extendSchedule,
  getDaily,
  isContiguous,
  nextDailyResetAt,
  noRepeatDays,
  regenerateFrom,
  type Question,
  type DailyScheduleFile,
} from '@t10/domain'

const utc = (iso: string) => Date.parse(iso)

describe('dailyKeyFromInstant (Europe/London)', () => {
  const cases: [string, string][] = [
    // Winter (GMT)
    ['2026-12-08T22:59:00Z', '2026-12-08'],
    ['2026-12-08T23:00:00Z', '2026-12-08'],
    ['2026-12-08T23:59:59Z', '2026-12-08'],
    ['2026-12-09T00:00:00Z', '2026-12-09'],
    // Summer (BST): 23:00 UTC is already midnight in London
    ['2026-07-01T22:59:00Z', '2026-07-01'],
    ['2026-07-01T23:00:00Z', '2026-07-02'],
    ['2026-07-01T23:59:59Z', '2026-07-02'],
    ['2026-07-02T00:00:00Z', '2026-07-02'],
    // Spring forward 2026-03-29 01:00 UTC
    ['2026-03-28T23:59:00Z', '2026-03-28'],
    ['2026-03-29T00:00:00Z', '2026-03-29'],
    ['2026-03-29T22:59:00Z', '2026-03-29'],
    ['2026-03-29T23:00:00Z', '2026-03-30'],
    // Fall back 2026-10-25 01:00 UTC
    ['2026-10-24T22:59:00Z', '2026-10-24'],
    ['2026-10-24T23:00:00Z', '2026-10-25'],
    ['2026-10-25T00:59:59Z', '2026-10-25'],
    ['2026-10-25T23:00:00Z', '2026-10-25'],
    ['2026-10-25T23:59:59Z', '2026-10-25'],
    ['2026-10-26T00:00:00Z', '2026-10-26'],
  ]
  it.each(cases)('%s is %s', (iso, key) => {
    expect(dailyKeyFromInstant(utc(iso))).toBe(key)
  })
})

describe('nextDailyResetAt', () => {
  const cases: [string, string][] = [
    ['2026-12-08T10:00:00Z', '2026-12-09T00:00:00Z'],
    ['2026-07-01T10:00:00Z', '2026-07-01T23:00:00Z'],
    ['2026-07-01T23:30:00Z', '2026-07-02T23:00:00Z'],
    ['2026-03-28T12:00:00Z', '2026-03-29T00:00:00Z'],
    ['2026-03-29T12:00:00Z', '2026-03-29T23:00:00Z'],
    ['2026-10-24T12:00:00Z', '2026-10-24T23:00:00Z'],
    ['2026-10-25T12:00:00Z', '2026-10-26T00:00:00Z'],
    ['2026-12-09T00:00:00Z', '2026-12-10T00:00:00Z'],
  ]
  it.each(cases)('after %s is %s', (iso, reset) => {
    expect(nextDailyResetAt(utc(iso))).toBe(utc(reset))
  })

  it('is exactly the instant the key changes, all year', () => {
    for (let t = utc('2026-01-01T00:00:00Z'); t < utc('2027-01-02T00:00:00Z'); t += 6 * 3_600_000) {
      const reset = nextDailyResetAt(t)
      expect(reset).toBeGreaterThan(t)
      expect(dailyKeyFromInstant(reset - 1)).toBe(dailyKeyFromInstant(t))
      expect(dailyKeyFromInstant(reset)).toBe(addDays(dailyKeyFromInstant(t), 1))
    }
  })
})

describe('nextDailyResetAt UTC offsets', () => {
  it('BST: midnight London is 23:00 UTC the same day', () => {
    expect(new Date(nextDailyResetAt(utc('2026-06-15T12:00:00Z'))).toISOString()).toBe(
      '2026-06-15T23:00:00.000Z',
    )
  })

  it('GMT: midnight London is 00:00 UTC the next day', () => {
    expect(new Date(nextDailyResetAt(utc('2026-12-15T12:00:00Z'))).toISOString()).toBe(
      '2026-12-16T00:00:00.000Z',
    )
  })
})

describe('roundBreakdown', () => {
  const rec = (result: AnswerResult, points = 0): AnswerRecord => ({
    questionId: 'q',
    input: '',
    result,
    points,
    atMs: 0,
    skips: 0,
  })
  const round = (records: AnswerRecord[]) =>
    ({ timing: 'relaxed', startedAt: 0, finishedAt: 5000, records }) as unknown as RoundResult

  it('counts extra and ambiguous as incorrect; skipped and unanswered as skipped', () => {
    const b = roundBreakdown(
      round([
        rec({ kind: 'extra' } as AnswerResult),
        rec({ kind: 'ambiguous', candidates: ['a', 'b'] }),
        rec({ kind: 'none' }),
        rec({ kind: 'skipped' }),
        rec({ kind: 'unanswered' }),
        rec({ kind: 'ranked' } as AnswerResult, 7),
      ]),
    )
    expect(b).toMatchObject({ correct: 1, incorrect: 3, skipped: 2, untimed: true })
  })
})

const generator = join(process.cwd(), '../../packages/content/scripts/generate-daily-schedule.mjs')

describe('generate-daily-schedule script', () => {
  it('appends from the day after the last entry and leaves existing entries untouched', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sched-'))
    try {
      const target = join(dir, 'daily-schedule.json')
      const original = dailyScheduleJson as unknown as DailyScheduleFile
      writeFileSync(target, `${JSON.stringify(original, null, 2)}\n`)
      execFileSync(
        process.execPath,
        [generator, '--file', target, '--days', '2', '--allow-draft'],
        { stdio: 'pipe' },
      )
      const after = JSON.parse(readFileSync(target, 'utf8')) as DailyScheduleFile
      const oldKeys = Object.keys(original.entries).sort()
      const last = oldKeys.at(-1) as string
      const newKeys = Object.keys(after.entries).sort()
      expect(newKeys).toHaveLength(oldKeys.length + 2)
      expect(newKeys.slice(-2)).toEqual([addDays(last, 1), addDays(last, 2)])
      for (const k of oldKeys) expect(after.entries[k]).toEqual(original.entries[k])
      expect(isContiguous(after)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)
})

describe('streak over Daily keys', () => {
  it('stays unbroken across both DST transitions', () => {
    const keys = [
      '2026-03-28',
      '2026-03-29',
      '2026-03-30',
      '2026-10-24',
      '2026-10-25',
      '2026-10-26',
    ]
    expect(computeDailyStats(keys, '2026-03-30').currentStreak).toBe(3)
    expect(computeDailyStats(keys, '2026-10-26').currentStreak).toBe(3)
  })

  it('a play at 23:30 UTC in summer counts for the next London date', () => {
    const key = dailyKeyFromInstant(utc('2026-07-01T23:30:00Z'))
    expect(computeDailyStats([key], '2026-07-02')).toMatchObject({
      currentStreak: 1,
      playedToday: true,
    })
  })
})

describe('committed schedule', () => {
  const file = dailyScheduleJson as unknown as DailyScheduleFile
  const keys = Object.keys(file.entries).sort()

  it('has at least 30 contiguous London dates starting 2026-12-08', () => {
    expect(keys.length).toBeGreaterThanOrEqual(30)
    expect(keys[0]).toBe('2026-12-08')
    expect(isContiguous(file)).toBe(true)
    expect(file.timeZone).toBe('Europe/London')
  })

  it('pins 6 known ids per round; contentVersion drift is a warning (ADR-0007 §4)', () => {
    const byId = new Map(seedQuestions.map((q) => [q.id, q]))
    const drift: string[] = []
    for (const key of keys) {
      for (const d of ['easy', 'medium', 'hard'] as const) {
        const refs = file.entries[key]?.[d] ?? []
        expect(refs, `${key} ${d}`).toHaveLength(6)
        for (const ref of refs) {
          const q = byId.get(ref.id)
          expect(q, `${key} ${d}: unknown id ${ref.id}`).toBeDefined()
          if (q && q.contentVersion !== ref.contentVersion) drift.push(key)
        }
      }
    }
    if (drift.length > 0) {
      console.warn(`Schedule contentVersion drift on: ${[...new Set(drift)].join(', ')}`)
    }
  })

  it('getDaily serves the pinned entry and falls back after the last date', () => {
    const last = keys.at(-1) as string
    const hit = getDaily(keys[0] as string, seedQuestions, file.entries)
    expect(hit.source).toBe('schedule')
    expect(hit.rounds.easy.map((q) => q.id)).toEqual(
      file.entries[keys[0] as string]?.easy.map((r) => r.id),
    )
    const miss = getDaily(addDays(last, 1), seedQuestions, file.entries, {
      statuses: ['verified', 'draft'],
    })
    expect(miss.source).toBe('fallback')
    expect(miss.rounds.easy).toHaveLength(6)
  })
})

describe('extendSchedule (append-only)', () => {
  const opts = { today: '2026-12-08', days: 3, generatedAt: '2026-12-08T10:00:00Z' }

  it('appends after the latest key and leaves existing entries identical', () => {
    const first = extendSchedule(emptySchedule(), seedQuestions, { ...opts, allowDraft: true })
    const second = extendSchedule(first, seedQuestions, {
      ...opts,
      today: '2026-12-09',
      generatedAt: '2027-01-01T00:00:00Z',
      allowDraft: true,
    })
    expect(Object.keys(second.entries)).toHaveLength(6)
    expect(Object.keys(second.entries).at(-1)).toBe('2026-12-13')
    expect(() => assertAppendOnly(first, second)).not.toThrow()
  })

  it('assertAppendOnly refuses an edit or a removal', () => {
    const base = extendSchedule(emptySchedule(), seedQuestions, { ...opts, allowDraft: true })
    const edited = structuredClone(base)
    ;(edited.entries['2026-12-08']?.easy[0] as { contentVersion: number }).contentVersion = 2
    expect(() => assertAppendOnly(base, edited)).toThrow(/2026-12-08/)
    const removed = structuredClone(base)
    delete removed.entries['2026-12-09']
    expect(() => assertAppendOnly(base, removed)).toThrow(/2026-12-09/)
  })

  it('refuses when a future entry pins a stale contentVersion', () => {
    const base = extendSchedule(emptySchedule(), seedQuestions, { ...opts, allowDraft: true })
    // An entry from `today` on, not 12-08: with a large bank no question repeats within the schedule.
    const pinnedId = base.entries['2026-12-10']?.easy[0]?.id
    expect(pinnedId).toBeTruthy()
    const bumped = seedQuestions.map((q) => (q.id === pinnedId ? { ...q, contentVersion: 2 } : q))
    expect(() =>
      extendSchedule(base, bumped, { ...opts, today: '2026-12-09', allowDraft: true }),
    ).toThrow(/pins/)
  })

  it('needs --allow-draft while every question is draft', () => {
    expect(() =>
      extendSchedule(emptySchedule(), seedQuestions, { ...opts, allowDraft: false }),
    ).toThrow(/allow-draft/)
  })

  it('marks entries containing drafts as prototype', () => {
    const f = extendSchedule(emptySchedule(), seedQuestions, { ...opts, allowDraft: true })
    expect(f.entries['2026-12-08']?.prototype).toBe(true)
  })
})

describe('extendSchedule: no-repeat window (ADR-0007 §4a)', () => {
  const template = seedQuestions[0] as Question
  /** A bank of `n` draft questions per tier, two categories each, ids `<tier>-<i>`. */
  const bank = (sizes: Partial<Record<'easy' | 'medium' | 'hard', number>>): Question[] =>
    (['easy', 'medium', 'hard'] as const).flatMap((d) =>
      Array.from({ length: sizes[d] ?? 0 }, (_, i) => ({
        ...template,
        id: `${d}-${String(i).padStart(3, '0')}`,
        difficulty: d,
        categoryId: `cat-${i % 4}`,
      })),
    )
  const opts = { today: '2026-12-08', generatedAt: '2026-12-08T10:00:00Z', allowDraft: true }
  /** Smallest gap, in days, between two uses of the same question. */
  const minGap = (file: DailyScheduleFile) => {
    const last = new Map<string, number>()
    let min = Infinity
    Object.keys(file.entries)
      .sort()
      .forEach((k, day) => {
        const e = file.entries[k]
        for (const ref of [...(e?.easy ?? []), ...(e?.medium ?? []), ...(e?.hard ?? [])]) {
          const prev = last.get(ref.id)
          if (prev !== undefined) min = Math.min(min, day - prev)
          last.set(ref.id, day)
        }
      })
    return min
  }

  it.each([
    [0, 0],
    [6, 0],
    [12, 1],
    [36, 5],
    [186, 30],
    [932, 60],
  ])('a tier of %i questions rests each for %i days', (size, days) => {
    expect(noRepeatDays(size)).toBe(days)
  })

  it('never brings a question back inside its tier window, across separate runs', () => {
    const questions = bank({ easy: 60, medium: 36, hard: 12 }) // windows 9, 5, 1
    const first = extendSchedule(emptySchedule(), questions, { ...opts, days: 20 })
    const both = extendSchedule(first, questions, { ...opts, days: 20 })
    const tierGap = (tier: 'easy' | 'medium' | 'hard') =>
      minGap({
        ...both,
        entries: Object.fromEntries(
          Object.entries(both.entries).map(([k, e]) => [
            k,
            { ...e, easy: [], medium: [], hard: [], [tier]: e[tier] },
          ]),
        ),
      })
    expect(tierGap('easy')).toBeGreaterThan(9)
    expect(tierGap('medium')).toBeGreaterThan(5)
    expect(tierGap('hard')).toBeGreaterThan(1)
  })

  it('warns about small tiers, and about each repeat it had to allow', () => {
    const warnings: string[] = []
    // Hard has 3 questions: it borrows from medium, whose window is 1 day, so a resting medium question returns.
    extendSchedule(emptySchedule(), bank({ easy: 200, medium: 12, hard: 3 }), {
      ...opts,
      days: 10,
      warn: (m) => warnings.push(m),
    })
    expect(warnings).toContainEqual(expect.stringMatching(/^medium: 12 eligible questions/))
    expect(warnings).toContainEqual(expect.stringMatching(/^hard: 3 eligible questions/))
    expect(warnings.some((m) => /^easy:/.test(m))).toBe(false)
    expect(warnings).toContainEqual(expect.stringMatching(/repeats after \d+ days/))
  })

  it('the committed seed: a full month without a repeat on easy', () => {
    const f = extendSchedule(emptySchedule(), seedQuestions, { ...opts, days: 30 })
    const easy = Object.values(f.entries).flatMap((e) => e.easy.map((r) => r.id))
    expect(new Set(easy).size).toBe(easy.length)
  })
})

describe('regenerateFrom (prototype days only, ADR-0007 §4b)', () => {
  const opts = { generatedAt: '2026-12-21T10:00:00Z', allowDraft: true }
  const base = extendSchedule(emptySchedule(), seedQuestions.slice(0, 120), {
    ...opts,
    today: '2026-12-08',
    days: 20,
  })

  it('keeps days before `from`, regenerates the rest to the same last day with the current bank', () => {
    const after = regenerateFrom(base, seedQuestions, '2026-12-22', {
      ...opts,
      today: '2026-12-21',
    })
    const keys = Object.keys(after.entries).sort()
    expect(keys).toEqual(Object.keys(base.entries).sort())
    for (const k of keys.filter((k) => k < '2026-12-22'))
      expect(after.entries[k]).toEqual(base.entries[k])
    expect(after.entries['2026-12-22']).not.toEqual(base.entries['2026-12-22'])
    expect(isContiguous(after)).toBe(true)
  })

  it('refuses today or earlier, and any day that is not a prototype', () => {
    expect(() =>
      regenerateFrom(base, seedQuestions, '2026-12-21', { ...opts, today: '2026-12-21' }),
    ).toThrow(/only days after today/)
    const published = structuredClone(base)
    ;(published.entries['2026-12-25'] as { prototype: boolean }).prototype = false
    expect(() =>
      regenerateFrom(published, seedQuestions, '2026-12-22', { ...opts, today: '2026-12-21' }),
    ).toThrow(/non-prototype days: 2026-12-25/)
  })
})

import { describe, expect, it } from 'vitest'
import dailyScheduleJson from '../data/daily-schedule.json'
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
  type DailyScheduleFile,
} from '../domain'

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

  it('has 30 contiguous London dates starting 2026-12-08', () => {
    expect(keys).toHaveLength(30)
    expect(keys[0]).toBe('2026-12-08')
    expect(isContiguous(file)).toBe(true)
    expect(file.timeZone).toBe('Europe/London')
  })

  it('pins 6 known ids with the bank contentVersion per round', () => {
    const byId = new Map(seedQuestions.map((q) => [q.id, q]))
    for (const key of keys) {
      for (const d of ['easy', 'medium', 'hard'] as const) {
        const refs = file.entries[key]?.[d] ?? []
        expect(refs, `${key} ${d}`).toHaveLength(6)
        for (const ref of refs) expect(byId.get(ref.id)?.contentVersion).toBe(ref.contentVersion)
      }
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
    const bumped = seedQuestions.map((q, i) => (i === 0 ? { ...q, contentVersion: 2 } : q))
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

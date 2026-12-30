import { beforeEach, describe, expect, it, vi } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import {
  createRound,
  getDaily,
  roundReducer,
  selectDailyIds,
  toRoundResult,
  type Difficulty,
  type Question,
  type RoundResult,
} from '@t10/domain'
import { LocalProgressRepository } from '../data/repositories/local'
import { readKey, writeKey } from '../storage'
import { dailySchema, historySchema } from '../storage/schemas'
import { z } from 'zod'

const T0 = new Date(2026, 11, 8, 10, 0, 0).getTime()
const byId = (id: string) => seedQuestions.find((x) => x.id === id) as Question

const play = (roundId: string, difficulty: Difficulty, dateKey: string, answers: string[]) => {
  const questions = ['geo-us-states-by-total-area', 'sci-largest-solar-system-bodies-by-diameter']
    .map(byId)
    .concat(byId('hist-longest-lived-us-presidents'))
  let s = roundReducer(
    createRound({
      roundId,
      mode: 'daily',
      dateKey,
      difficulty,
      timing: 'timed',
      questions,
    }),
    { type: 'START', now: T0 },
  )
  answers.forEach((text, i) => {
    s = roundReducer(s, { type: 'SUBMIT', text, now: T0 + 1000 * (i + 1) })
  })
  while (s.phase === 'playing') {
    s = roundReducer(s, { type: 'SUBMIT', text: 'nonsense', now: T0 + 30_000 })
    // A miss holds the question while a second guess is on offer (ADR-0020).
    s = roundReducer(s, { type: 'CONTINUE', now: T0 + 30_000 })
  }
  return toRoundResult(s) as RoundResult
}

describe('corrupt storage recovery', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  const ns = (k: string) => `t10:v1:${k}`
  const backups = () => Object.keys(window.localStorage).filter((k) => k.startsWith('t10:corrupt:'))

  it.each([
    ['not json', '{{{'],
    ['wrong envelope', JSON.stringify({ hello: 1 })],
    ['envelope without data', JSON.stringify({ v: 1 })],
    ['unknown older version', JSON.stringify({ v: 0, data: [] })],
    ['wrong shape', JSON.stringify({ v: 1, data: { nope: true } })],
    ['null payload', 'null'],
  ])('%s: falls back, removes the key and keeps a backup', (_n, raw) => {
    window.localStorage.setItem(ns('history'), raw)
    expect(readKey('history', historySchema, [])).toEqual([])
    expect(window.localStorage.getItem(ns('history'))).toBeNull()
    expect(backups()).toHaveLength(1)
    expect(window.localStorage.getItem(backups()[0] as string)).toBe(raw)
  })

  it('newer version: falls back but leaves the saved data untouched', () => {
    const raw = JSON.stringify({ v: 99, data: [] })
    window.localStorage.setItem(ns('history'), raw)
    expect(readKey('history', historySchema, [])).toEqual([])
    expect(window.localStorage.getItem(ns('history'))).toBe(raw)
    expect(backups()).toHaveLength(0)
  })

  it('resets only the broken key', async () => {
    const repo = new LocalProgressRepository()
    const good = play('daily-easy', 'easy', '2026-12-08', ['Alaska', 'Jupiter', 'Gerald Ford'])
    await repo.recordResult(good)
    window.localStorage.setItem(ns('history'), '%%%')
    expect(await repo.getHistory()).toEqual([])
    expect((await repo.getDaily('2026-12-08')).easy?.score).toBe(good.score)
  })

  it('discards a stored value that fails per-field validation', () => {
    window.localStorage.setItem(ns('seen'), JSON.stringify({ v: 1, data: ['ok', 42] }))
    expect(readKey('seen', z.array(z.string()), [])).toEqual([])
  })

  it('round-trips valid data', () => {
    writeKey('seen', ['a', 'b'])
    expect(readKey('seen', z.array(z.string()), [])).toEqual(['a', 'b'])
    expect(JSON.parse(window.localStorage.getItem(ns('seen')) as string)).toEqual({
      v: 1,
      data: ['a', 'b'],
    })
  })

  it('loads a corrupt active round as none', async () => {
    window.localStorage.setItem(ns('active-round'), JSON.stringify({ v: 1, data: { roundId: 1 } }))
    expect(await new LocalProgressRepository().loadActive()).toBeNull()
  })
})

describe('progress repository', () => {
  beforeEach(() => window.localStorage.clear())

  it('records a daily round once per difficulty and day (no replay overwrite)', async () => {
    const repo = new LocalProgressRepository()
    const first = play('daily-easy', 'easy', '2026-12-08', ['Alaska', 'Jupiter', 'Gerald Ford'])
    const replay = play('daily-easy', 'easy', '2026-12-08', ['Texas', 'Neptune', 'Madison'])
    await repo.recordResult(first)
    await repo.recordResult({ ...replay, startedAt: replay.startedAt + 5 })
    expect((await repo.getDaily('2026-12-08')).easy?.score).toBe(first.score)
  })

  it('ignores the same result written twice', async () => {
    const repo = new LocalProgressRepository()
    const r = play('daily-easy', 'easy', '2026-12-08', ['Alaska'])
    await repo.recordResult(r)
    await repo.recordResult(r)
    expect(await repo.getHistory()).toHaveLength(1)
  })

  it('keeps unlimited rounds out of the Daily record', async () => {
    const repo = new LocalProgressRepository()
    const r = { ...play('unl-easy', 'easy', '2026-12-08', ['Alaska']), mode: 'unlimited' as const }
    delete (r as { dateKey?: string }).dateKey
    await repo.recordResult(r)
    expect(await repo.getAllDaily()).toEqual({})
    expect(await repo.getHistory()).toHaveLength(1)
  })

  it('clears the active round when a result is recorded', async () => {
    const repo = new LocalProgressRepository()
    window.localStorage.setItem('t10:v1:active-round', '{"v":1,"data":null}')
    await repo.recordResult(play('daily-easy', 'easy', '2026-12-08', ['Alaska']))
    expect(window.localStorage.getItem('t10:v1:active-round')).toBeNull()
  })

  it('validates what it stores against the schema', async () => {
    const repo = new LocalProgressRepository()
    await repo.recordResult(play('daily-medium', 'medium', '2026-12-08', ['Alaska']))
    const raw = JSON.parse(window.localStorage.getItem('t10:v1:daily') as string)
    expect(dailySchema.safeParse(raw.data).success).toBe(true)
  })

  it('reset clears history, daily and seen', async () => {
    const repo = new LocalProgressRepository()
    await repo.recordResult(play('daily-easy', 'easy', '2026-12-08', ['Alaska']))
    await repo.addSeen(['a'])
    await repo.resetProgress()
    expect(await repo.getHistory()).toEqual([])
    expect(await repo.getAllDaily()).toEqual({})
    expect(await repo.loadSeen()).toEqual([])
  })
})

describe('daily determinism', () => {
  const statuses = ['verified', 'draft'] as const
  const dates = Array.from({ length: 60 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, 1 + i))
    return d.toISOString().slice(0, 10)
  })

  it('returns the same ids for the same date on repeated calls and shuffled banks', () => {
    for (const date of dates) {
      const a = selectDailyIds(date, seedQuestions, { statuses })
      const b = selectDailyIds(date, [...seedQuestions].reverse(), { statuses })
      expect(b, date).toEqual(a)
      expect(getDaily(date, seedQuestions, {}, { statuses }).rounds.easy.map((x) => x.id)).toEqual(
        a.easy,
      )
    }
  })

  it('always fills 6 distinct questions per round from the matching difficulty first', () => {
    for (const date of dates) {
      const ids = selectDailyIds(date, seedQuestions, { statuses })
      for (const d of ['easy', 'medium', 'hard'] as const) {
        expect(new Set(ids[d]).size, `${date} ${d}`).toBe(6)
      }
    }
  })

  it('varies across dates', () => {
    const sig = new Set(
      dates.map((d) => selectDailyIds(d, seedQuestions, { statuses }).easy.join()),
    )
    expect(sig.size).toBeGreaterThan(5)
  })

  it('never selects a retired or draft question for Daily when only verified is allowed', () => {
    const only = seedQuestions.map((x) => ({
      ...x,
      verification: { ...x.verification, approvalStatus: 'retired' as const },
    }))
    expect(selectDailyIds('2026-12-08', only, { statuses }).easy).toEqual([])
  })

  // Published Dailies are pinned in daily-schedule.json, so this guards the fallback and the generator. Changed
  // on purpose only when the rule for picking changes (last: ADR-0051, a pool for each difficulty).
  it('pins the selection for one date (changing it breaks published Dailies)', () => {
    expect(selectDailyIds('2026-12-08', seedQuestions, { statuses })).toMatchInlineSnapshot(`
      {
        "easy": [
          "art-most-played-party-games-uk-2026",
          "geo-asian-countries-by-area",
          "food-favourite-crisps-uk-2020",
          "sci-heaviest-organs-in-the-human-body",
          "music-best-selling-singles-all-time-uk",
          "tv-most-popular-comedians-uk-2026",
        ],
        "hard": [
          "sport-f1-2016-drivers-championship-points",
          "econ-countries-largest-diamond-exports-2024",
          "geo-austrian-cities-by-population-2025",
          "music-best-selling-albums-2010s-uk",
          "sci-research-and-development-spending-2024",
          "tech-eu-countries-highest-rail-share-of-passenger-travel-2023",
        ],
        "medium": [
          "lit-india-languages-most-native-speakers",
          "history-moments-britons-wish-they-had-seen-2018",
          "geo-most-visited-cities-by-international-arrivals-2018",
          "tech-best-selling-playstation-5-games",
          "film-highest-grossing-films-of-the-1970s",
          "food-maize-producing-countries-2022",
        ],
      }
    `)
  })
})

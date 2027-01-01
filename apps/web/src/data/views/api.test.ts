import { describe, expect, it, vi } from 'vitest'
import { buildShareText, roundBreakdown } from '@t10/domain'
import { ApiClient } from '../api/client'
import { createApi } from '../api/endpoints'
import { ApiViews, roundResultOf } from './api'

const EASY = '01a25a3f-fe28-76a3-b0d0-d07e8e3d3401'
const MEDIUM = '01a25a3f-fe28-76a3-b0d0-d07e8e3d3402'
const UNL = '01a25a3f-fe28-76a3-b0d0-d07e8e3d3403'
const OLD = '01a25a3f-fe28-76a3-b0d0-d07e8e3d3404'
const TODAY = '2026-12-09'

type Player = {
  status: 'unanswered' | 'skipped' | 'answered'
  input: string | null
  points: number
  feedback: unknown
}
const ranked = (rank: number): Player => ({
  status: 'answered',
  input: `typed ${rank}`,
  points: 11 - rank,
  feedback: { kind: 'ranked', rank, matched: `A${rank}`, points: 11 - rank },
})
const PLAYERS: Player[] = [
  ranked(1),
  {
    status: 'answered',
    input: 'close',
    points: 0,
    feedback: { kind: 'extra', rank: 12, points: 0 },
  },
  { status: 'answered', input: 'nope', points: 0, feedback: { kind: 'none', points: 0 } },
  { status: 'skipped', input: null, points: 0, feedback: null },
  { status: 'unanswered', input: null, points: 0, feedback: null },
  ranked(4),
]

function results(over: Record<string, unknown> = {}) {
  return {
    roundId: EASY,
    mode: 'daily',
    dateKey: TODAY,
    difficulty: 'easy',
    timing: 'timed',
    durationMs: 120_000,
    startedAt: '2026-12-09T10:00:00.000Z',
    endReason: 'completed',
    score: 17,
    finishedAt: '2026-12-09T10:01:10.000Z',
    pausedMs: 10_000,
    questions: PLAYERS.map((player, position) => ({
      position,
      questionId: `q-${position}`,
      prompt: `Prompt ${position}`,
      rankHint: 'Ranked by size',
      categoryId: 'geo',
      ranking: {
        metric: 'Size',
        order: 'desc',
        rankingEffectiveDate: '2026-01-01',
        methodology: 'Measured.',
      },
      answers: Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, canonical: `A${i + 1}` })),
      extraAnswers: [
        { rank: 11, canonical: 'A11' },
        { rank: 12, canonical: 'A12' },
      ],
      sources: [{ title: 'Src', url: 'https://example.org', sourceRetrievedOn: '2026-01-02' }],
      player,
    })),
    ...over,
  }
}

const status = (s: 'not-played' | 'playing' | 'finished', roundId: string | null = null) => ({
  published: true,
  status: s,
  roundId,
  score: s === 'finished' ? 17 : null,
})

const dailyToday = {
  dateKey: TODAY,
  serverNow: '2026-12-09T12:00:00.000Z',
  nextResetAt: '2026-12-10T00:00:00.000Z',
  difficulties: {
    easy: status('finished', EASY),
    medium: status('playing', MEDIUM),
    hard: status('not-played'),
  },
  streak: { current: 3, longest: 5 },
}

const item = (roundId: string, over: Record<string, unknown> = {}) => ({
  roundId,
  source: 'live',
  mode: 'unlimited',
  dateKey: null,
  difficulty: 'mixed',
  timing: 'timed',
  durationMs: 90_000,
  startedAt: '2026-12-09T09:00:00.000Z',
  finishedAt: '2026-12-09T09:01:00.000Z',
  endReason: 'completed',
  score: 12,
  maxScore: 60,
  breakdown: { correct: 2, incorrect: 1, skipped: 3, elapsedMs: 60_000 },
  ...over,
})

/** A fake backend: answers each GET from `routes`, 404 otherwise. */
function views(routes: Record<string, unknown>) {
  const fetchImpl = vi.fn(async (url: string) => {
    const path = url.replace('/api/v1', '')
    if (!(path in routes)) {
      return new Response(JSON.stringify({ type: 'not_found', title: 'Not found', status: 404 }), {
        status: 404,
        headers: { 'content-type': 'application/problem+json' },
      })
    }
    return new Response(JSON.stringify(routes[path]), { status: 200 })
  })
  const api = createApi(new ApiClient({ fetch: fetchImpl as unknown as typeof fetch }))
  return { views: new ApiViews(api), fetchImpl }
}

describe('roundResultOf', () => {
  it('maps the server reveal onto a RoundResult the results page and share text understand', () => {
    const r = roundResultOf(results() as never)
    expect(r).toMatchObject({
      roundId: 'daily-easy',
      mode: 'daily',
      dateKey: TODAY,
      startedAt: Date.parse('2026-12-09T10:00:00.000Z'),
      finishedAt: Date.parse('2026-12-09T10:01:10.000Z'),
      pausedMs: 10_000,
      score: 17,
      maxScore: 60,
      questionIds: ['q-0', 'q-1', 'q-2', 'q-3', 'q-4', 'q-5'],
    })
    expect(r.records.map((x) => x.result.kind)).toEqual([
      'ranked',
      'extra',
      'none',
      'skipped',
      'unanswered',
      'ranked',
    ])
    const extra = r.records[1]?.result
    expect(extra?.kind === 'extra' && extra.entry.canonical).toBe('A12')
    expect(r.records.map((x) => x.input)).toEqual(['typed 1', 'close', 'nope', '', '', 'typed 4'])
    // Time used leaves out the rest: 70 s on the clock, 10 s resting.
    expect(roundBreakdown(r)).toEqual({
      correct: 2,
      incorrect: 2,
      skipped: 2,
      elapsedMs: 60_000,
      untimed: false,
    })
    expect(buildShareText({ kind: 'daily-round', result: r, url: 'https://x' })).toContain(
      '🟨⬛⬛⬛⬛🟧',
    )
  })

  it('names unlimited rounds by mode and difficulty, and leaves out dateKey and a zero rest', () => {
    const r = roundResultOf(
      results({ mode: 'unlimited', dateKey: null, difficulty: 'mixed', pausedMs: 0 }) as never,
    )
    expect(r.roundId).toBe('unl-mixed')
    expect('dateKey' in r).toBe(false)
    expect('pausedMs' in r).toBe(false)
  })
})

describe('roundResultOf on Hard (ADR-0035)', () => {
  it('keeps what a miss cost, and leaves it out where nothing was lost', () => {
    const base = results({ difficulty: 'hard' })
    const questions = base.questions.map((q, i) =>
      i === 2
        ? { ...q, player: { ...q.player, feedback: { kind: 'none', points: 0, lost: 5 } } }
        : q,
    )
    const r = roundResultOf({ ...base, questions } as never)
    expect(r.records.map((x) => x.lost)).toEqual([
      undefined,
      undefined,
      5,
      undefined,
      undefined,
      undefined,
    ])
    expect('lost' in (r.records[1] ?? {})).toBe(false)
  })
})

describe('ApiViews', () => {
  it('daily today: scores and points by question of finished rounds, rounds in progress, the server streak', async () => {
    const { views: v } = views({
      '/daily/today': dailyToday,
      [`/rounds/${EASY}/results`]: results(),
    })
    const day = await v.daily(TODAY)
    expect(day.dateKey).toBe(TODAY)
    expect(day.playing).toEqual(['medium'])
    expect(day.streak).toEqual({ current: 3, longest: 5 })
    expect(day.summary).toMatchObject({ total: 17, played: 1 })
    expect(day.summary.rounds[0]?.result?.records.map((r) => r.points)).toEqual([10, 0, 0, 0, 0, 7])
    expect(day.summary.rounds[1]?.result).toBeNull()
  })

  it('daily today: keeps what a miss on Hard cost', async () => {
    const base = results()
    const questions = base.questions.map((q, i) =>
      i === 2
        ? { ...q, player: { ...q.player, feedback: { kind: 'none', points: 0, lost: 5 } } }
        : q,
    )
    const { views: v } = views({
      '/daily/today': dailyToday,
      [`/rounds/${EASY}/results`]: { ...base, questions },
    })
    const day = await v.daily(TODAY)
    expect(day.summary.rounds[0]?.result?.records[2]).toEqual({ points: 0, lost: 5 })
    expect(day.summary.rounds[0]?.result?.records[1]).toEqual({ points: 0 })
  })

  it('daily levels: one request, then known at once for that day only', async () => {
    const { views: v, fetchImpl } = views({ '/daily/today': dailyToday })
    expect(v.knownDailyLevels(TODAY)).toBeNull()
    const day = await v.dailyLevels()
    expect(day).toEqual({
      dateKey: TODAY,
      levels: [
        { difficulty: 'easy', state: 'played', score: 17 },
        { difficulty: 'medium', state: 'playing', score: null },
        { difficulty: 'hard', state: 'ready', score: null },
      ],
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(v.knownDailyLevels(TODAY)).toEqual(day)
    expect(v.knownDailyLevels('2026-12-10')).toBeNull()
  })

  it('achievements: asks only while they are on, and leaves out one this build does not know (ADR-0045)', async () => {
    const at = '2026-12-09T10:00:00.000Z'
    const answers = {
      '/me/achievements': {
        earned: [
          { id: 'ten-pointer', earnedAt: at, seen: false },
          { id: 'one-from-the-future', earnedAt: at, seen: false },
        ],
        progress: [{ id: 'high-five', current: 1, target: 5 }],
      },
    }
    const features = { leagues: false, signIn: [], achievements: true }
    const on = views({ '/features': features, ...answers })
    expect(await on.views.achievements()).toEqual({
      earned: [{ id: 'ten-pointer', earnedAt: Date.parse(at), seen: false }],
      progress: { 'high-five': { current: 1, target: 5 } },
      medals: [],
    })
    const off = views({ '/features': { ...features, achievements: false }, ...answers })
    expect(await off.views.achievements()).toBeNull()
    expect(off.fetchImpl).toHaveBeenCalledOnce()
    // An older server knows nothing about them.
    expect(
      await views({ '/features': { leagues: false, signIn: [] } }).views.achievements(),
    ).toBeNull()
  })

  it('medals: the highest tier earned, and the tiers not shown yet (ADR-0048)', async () => {
    const earnedAt = '2026-12-09T10:00:00.000Z'
    const { views: v } = views({
      '/features': { leagues: false, signIn: [], achievements: true },
      '/me/achievements': {
        earned: [
          { id: 'medal-film-silver', earnedAt, seen: false },
          { id: 'medal-film-bronze', earnedAt, seen: true },
          { id: 'medal-chess-bronze', earnedAt, seen: false },
        ],
        progress: [],
        medals: [
          { id: 'film', count: 103 },
          { id: 'art', count: 2 },
          { id: 'chess', count: 30 },
        ],
      },
    })
    expect(await v.achievements()).toEqual({
      earned: [],
      progress: {},
      medals: [
        {
          id: 'film',
          count: 103,
          tier: 'silver',
          earnedAt: Date.parse(earnedAt),
          fresh: ['medal-film-silver'],
        },
        { id: 'art', count: 2, tier: null, fresh: [] },
      ],
    })
    await v.achievementsSeen(['medal-film-silver'])
    expect((await v.achievements())?.medals[0]?.fresh).toEqual([])
  })

  it('achievements: a server that cannot be reached is an error, not "off"', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('offline')
    })
    const client = new ApiClient({
      fetch: fetchImpl as unknown as typeof fetch,
      sleep: async () => {},
    })
    await expect(new ApiViews(createApi(client)).achievements()).rejects.toThrow()
  })

  it('achievements: one that was shown is not new again on this visit, even if saying so failed', async () => {
    const { views: v } = views({
      '/features': { leagues: false, signIn: [], achievements: true },
      '/me/achievements': {
        earned: [{ id: 'ten-pointer', earnedAt: '2026-12-09T10:00:00.000Z', seen: false }],
        progress: [],
      },
    })
    await v.achievementsSeen(['ten-pointer']) // The fake answers 404.
    expect((await v.achievements())?.earned[0]?.seen).toBe(true)
  })

  it('distribution: the server placement, and null (never an error) when it cannot be read', async () => {
    const placed = {
      date: TODAY,
      difficulty: 'easy',
      max: 60,
      minCohort: 50,
      cohort: null,
      buckets: null,
      you: { score: 17, beatPercent: null, topPercent: null, detail: 'none' },
    }
    const { views: v, fetchImpl } = views({
      [`/daily/distribution?difficulty=easy&date=${TODAY}`]: placed,
    })
    expect(await v.distribution(TODAY, 'easy')).toEqual(placed)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    // Unknown route: the fake answers 404.
    expect(await v.distribution(TODAY, 'hard')).toBeNull()
  })

  it('percentiles: the final days, and an empty list (never an error) when unreadable', async () => {
    const days = [{ date: TODAY, score: 120, beatPercent: 80, topPercent: 20, detail: 'exact' }]
    const { views: v } = views({ '/me/percentiles': { days } })
    expect(await v.percentiles()).toEqual(days)
    const { views: none } = views({})
    expect(await none.percentiles()).toEqual([])
  })

  it('caches finished results for the session', async () => {
    const { views: v, fetchImpl } = views({
      '/daily/today': dailyToday,
      [`/rounds/${EASY}/results`]: results(),
    })
    await v.daily(TODAY)
    await v.daily(TODAY)
    const calls = fetchImpl.mock.calls.map((c) => c[0])
    expect(calls.filter((u) => u.endsWith('/results'))).toHaveLength(1)
    expect(calls.filter((u) => u.endsWith('/daily/today'))).toHaveLength(2)
  })

  it('another day: its Daily rounds from the history', async () => {
    const { views: v } = views({
      '/daily/today': dailyToday,
      '/me/history?limit=100': {
        items: [
          item(UNL),
          item(OLD, {
            mode: 'daily',
            dateKey: '2026-12-08',
            difficulty: 'hard',
            startedAt: '2026-12-08T20:00:00.000Z',
            finishedAt: '2026-12-08T20:01:00.000Z',
          }),
        ],
        nextCursor: null,
      },
      [`/rounds/${OLD}/results`]: results({
        roundId: OLD,
        dateKey: '2026-12-08',
        difficulty: 'hard',
        durationMs: 60_000,
      }),
    })
    const day = await v.daily('2026-12-08')
    expect(day.summary.played).toBe(1)
    expect(day.summary.rounds.find((r) => r.difficulty === 'hard')?.result?.score).toBe(17)
    expect(day.playing).toEqual([])
  })

  it('counts unlimited questions from the category counts', async () => {
    const counts = (easy: number, medium: number, hard: number) => ({
      easy,
      medium,
      hard,
      total: easy + medium + hard,
    })
    const { views: v } = views({
      '/categories': {
        categories: [
          { id: 'geo', label: 'Geography', questions: counts(4, 2, 1) },
          { id: 'film', label: 'Film', questions: counts(3, 0, 5) },
          { id: 'sport', label: 'Sport', questions: counts(9, 9, 9) },
        ],
      },
    })
    expect(await v.categories()).toEqual([
      { id: 'geo', label: 'Geography' },
      { id: 'film', label: 'Film' },
      { id: 'sport', label: 'Sport' },
    ])
    // ADR-0032: Easy counts easy questions only; the other levels count every question.
    expect(await v.countUnlimited({ categories: ['geo', 'film'], difficulty: 'easy' })).toBe(7)
    expect(await v.countUnlimited({ categories: ['geo', 'film'], difficulty: 'hard' })).toBe(15)
    expect(await v.countUnlimited({ categories: ['geo', 'film'], difficulty: 'mixed' })).toBe(15)
    expect(await v.countUnlimited({ categories: [], difficulty: 'hard' })).toBe(0)
  })

  it('stats: the server aggregates, the first history page and a cursor for the rest', async () => {
    const zero = {
      rounds: 0,
      averageScore: 0,
      bestScore: 0,
      averageTimeUsedMs: 0,
      averageTimeLeftMs: 0,
    }
    const { views: v } = views({
      '/me/stats': {
        dateKey: TODAY,
        rounds: 11,
        relaxedRounds: 0,
        totalScore: 132,
        averageScore: 12,
        bestScore: 30,
        byDifficulty: { easy: zero, medium: zero, hard: zero },
        byCategory: {},
        dailiesCompleted: 2,
        daily: {
          daysPlayed: 3,
          currentStreak: 1,
          longestStreak: 2,
          playedToday: true,
          lastPlayedOn: TODAY,
        },
      },
      '/me/history?limit=10': { items: [item(UNL)], nextCursor: 'next-1' },
      '/me/history?cursor=next-1&limit=100': { items: [item(OLD)], nextCursor: null },
    })
    const s = await v.stats()
    expect(s).toMatchObject({
      dailiesCompleted: 2,
      historyTotal: 11,
      historyCursor: 'next-1',
      scope: 'account',
    })
    expect('dateKey' in s.stats).toBe(false)
    expect(s.history).toEqual([
      {
        key: UNL,
        mode: 'unlimited',
        difficulty: 'mixed',
        timing: 'timed',
        score: 12,
        maxScore: 60,
        dateKey: TODAY,
        elapsedMs: 60_000,
        href: `/play/${UNL}/results`,
      },
    ])
    expect(await v.moreHistory('next-1')).toMatchObject({ rows: [{ key: OLD }], cursor: null })
  })

  describe('reveal', () => {
    it('by server round id, with the next Daily difficulty still to finish today', async () => {
      const { views: v } = views({
        '/daily/today': dailyToday,
        [`/rounds/${EASY}/results`]: results(),
      })
      const r = await v.reveal(EASY, null)
      expect(r?.result.roundId).toBe('daily-easy')
      expect(r?.questions.map((q) => q.id)).toEqual(['q-0', 'q-1', 'q-2', 'q-3', 'q-4', 'q-5'])
      expect(r?.nextDaily).toBe('medium')
    })

    it('by route id: today’s finished Daily round of that difficulty', async () => {
      const { views: v } = views({
        '/daily/today': dailyToday,
        [`/rounds/${EASY}/results`]: results(),
      })
      expect((await v.reveal('daily-easy', null))?.result.score).toBe(17)
    })

    it('by route id: the newest unlimited round of that difficulty, or one start time', async () => {
      const older = item(OLD, { startedAt: '2026-12-01T09:00:00.000Z' })
      const { views: v } = views({
        '/me/history?limit=100': { items: [item(UNL), older], nextCursor: null },
        [`/rounds/${UNL}/results`]: results({ roundId: UNL, mode: 'unlimited', dateKey: null }),
        [`/rounds/${OLD}/results`]: results({
          roundId: OLD,
          mode: 'unlimited',
          dateKey: null,
          score: 3,
        }),
      })
      expect((await v.reveal('unl-mixed', null))?.result.score).toBe(17)
      const pinned = await v.reveal('unl-mixed', Date.parse('2026-12-01T09:00:00.000Z'))
      expect(pinned?.result.score).toBe(3)
      expect(pinned?.nextDaily).toBeNull()
    })

    it('null for an unknown round, a 404 and a route id that is neither', async () => {
      const { views: v } = views({
        '/daily/today': dailyToday,
        '/me/history?limit=100': { items: [], nextCursor: null },
      })
      expect(await v.reveal(UNL, null)).toBeNull()
      expect(await v.reveal('unl-hard', null)).toBeNull()
      expect(await v.reveal('nonsense', null)).toBeNull()
    })
  })
})

describe('ApiViews: account (ADR-0019)', () => {
  const ME = {
    playerId: '01a25a3f-fe28-76a3-b0d0-d07e8e3d3499',
    kind: 'registered',
    profile: {
      username: 'Quiz_Rory',
      privateName: 'Rory',
      playerCode: 'ABCD2345',
      avatarId: 'default',
    },
    streak: { current: 4, longest: 9 },
  }
  const problem = (status: number, type: string) =>
    new Response(JSON.stringify({ type, title: type, status }), {
      status,
      headers: { 'content-type': 'application/problem+json' },
    })
  const withShuffle = (answer: () => Response) => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/me/name') && init?.method !== 'GET') return answer()
      if (url.endsWith('/league/name-reports')) return answer()
      if (url.endsWith('/me')) return new Response(JSON.stringify(ME), { status: 200 })
      return problem(404, 'not_found')
    })
    return {
      v: new ApiViews(createApi(new ApiClient({ fetch: fetchImpl as unknown as typeof fetch }))),
      fetchImpl,
    }
  }

  it('reports the current streak with the account', async () => {
    const { v } = withShuffle(() => problem(500, 'x'))
    expect(await v.account()).toEqual({
      kind: 'registered',
      name: 'Quiz_Rory',
      privateName: 'Rory',
      streak: 4,
      logins: [],
    })
  })

  it('asks for a new name and returns the one the server picked', async () => {
    const { v } = withShuffle(
      () =>
        new Response(JSON.stringify({ ...ME, profile: { ...ME.profile, username: 'LuckyYak77' } })),
    )
    expect(await v.shuffleName('main')).toEqual({ ok: true, name: 'LuckyYak77' })
  })

  it('answers with the private name when that is the one that changed (ADR-0042)', async () => {
    const { v } = withShuffle(
      () =>
        new Response(
          JSON.stringify({ ...ME, profile: { ...ME.profile, privateName: 'LuckyYak77' } }),
        ),
    )
    expect(await v.shuffleName('private')).toEqual({ ok: true, name: 'LuckyYak77' })
    expect(await v.chooseName('LuckyYak77', 'private')).toEqual({ ok: true, name: 'LuckyYak77' })
  })

  it('says when there were too many shuffles', async () => {
    const { v } = withShuffle(() => problem(429, 'rate_limited'))
    expect(await v.shuffleName('main')).toEqual({ ok: false, reason: 'busy' })
  })

  it('throws on anything else, for the page to say "try again"', async () => {
    const { v } = withShuffle(() => problem(403, 'csrf'))
    await expect(v.shuffleName('main')).rejects.toThrow()
  })

  it('returns a typed name once saved (ADR-0041)', async () => {
    const { v } = withShuffle(
      () =>
        new Response(JSON.stringify({ ...ME, profile: { ...ME.profile, username: 'QuizFox7' } })),
    )
    expect(await v.chooseName('QuizFox7', 'main')).toEqual({ ok: true, name: 'QuizFox7' })
  })

  it.each([
    [429, 'rate_limited', 'busy'],
    [409, 'username_taken', 'taken'],
    [422, 'name_not_allowed', 'refused'],
    [403, 'made_up_names_only', 'made-up-only'],
  ])('turns %i %s into %s', async (status, type, reason) => {
    const { v } = withShuffle(() => problem(status, type))
    expect(await v.chooseName('QuizFox7', 'main')).toEqual({ ok: false, reason })
  })

  it('throws on anything else, and reports a full report limit as false', async () => {
    await expect(
      withShuffle(() => problem(403, 'csrf')).v.chooseName('QuizFox7', 'main'),
    ).rejects.toThrow()
    const limited = withShuffle(() => problem(429, 'rate_limited')).v
    expect(await limited.reportName('QuizFox7')).toBe(false)
  })
})

describe('a title two answers share (ADR-0025)', () => {
  it('reaches the results page as a shared match', () => {
    const r = results()
    const [first, ...rest] = r.questions
    if (!first) throw new Error('no question')
    const feedback = { kind: 'ranked', rank: 1, matched: 'A1', points: 1, shared: true }
    const parsed = {
      ...r,
      questions: [{ ...first, player: { ...first.player, feedback } }, ...rest],
    }
    const records = roundResultOf(parsed as unknown as Parameters<typeof roundResultOf>[0]).records
    expect(records[0]?.result).toMatchObject({ kind: 'ranked', via: 'shared' })
    expect(records[5]?.result).toMatchObject({ kind: 'ranked', via: 'exact' })
  })
})

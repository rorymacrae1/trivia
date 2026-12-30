import { describe, expect, it } from 'vitest'
import type { LeagueView } from '@t10/contracts'
import { leagueLine } from '../lib/leagueTarget'
import {
  LEAGUE_SIZE,
  leagueTarget,
  type LeagueOutcome,
  leagueSeasonEndsAt,
  leagueSeasonLastDate,
  leagueSeasonOf,
  leagueZones,
  nextLeagueTier,
  rankBoard,
  rankLeague,
  rankRecords,
  type LeagueEntry,
  type LeagueRecord,
  type LeagueRecordView,
} from '@t10/domain'

const entry = (id: string, points: number, over: Partial<LeagueEntry> = {}): LeagueEntry => ({
  id,
  points,
  bestDay: points,
  lastFinishedAt: 1,
  ...over,
})
const league = (n: number) => Array.from({ length: n }, (_, i) => entry(`p${i}`, 1000 - i))
const moved = (n: number, tier: Parameters<typeof rankLeague>[1]) => {
  const ranked = rankLeague(league(n), tier)
  const count = (o: string) => ranked.filter((r) => r.outcome === o).length
  return [count('promoted'), count('relegated')]
}

describe('league week (ADR-0046)', () => {
  it.each([
    ['2026-12-28', '2026-12-28', '2027-01-03'],
    ['2027-01-01', '2026-12-28', '2027-01-03'],
    ['2027-01-03', '2026-12-28', '2027-01-03'],
    ['2027-01-04', '2027-01-04', '2027-01-10'],
    // A Monday that is also the first of a month is a week like any other.
    ['2027-02-01', '2027-02-01', '2027-02-07'],
    ['2028-02-29', '2028-02-28', '2028-03-05'],
  ])('%s is in the week from %s to %s', (date, first, last) => {
    expect(leagueSeasonOf(date)).toBe(first)
    expect(leagueSeasonLastDate(first)).toBe(last)
  })

  it.each([['2026-12-01'], ['2026-12-21'], ['2026-12-27']])(
    '%s is in the one season that was a month, cut short the day before weeks began',
    (date) => {
      expect(leagueSeasonOf(date)).toBe('2026-12-01')
      expect(leagueSeasonLastDate('2026-12-01')).toBe('2026-12-27')
    },
  )

  it.each([
    ['winter', '2027-01-04', '2027-01-11T00:00:00.000Z'],
    ['the week the clocks go forward', '2027-03-22', '2027-03-28T23:00:00.000Z'],
    ['the week the clocks go back', '2027-10-25', '2027-11-01T00:00:00.000Z'],
    ['December 2026', '2026-12-01', '2026-12-28T00:00:00.000Z'],
    ['a Monday week from before December 2026', '2026-12-21', '2026-12-28T00:00:00.000Z'],
  ])('ends at London midnight: %s', (_name, season, end) => {
    expect(new Date(leagueSeasonEndsAt(season)).toISOString()).toBe(end)
  })
})

describe('promotion and relegation (ADR-0019 §4)', () => {
  it('counts only those who played, and leaves the others where they are', () => {
    const idle = Array.from({ length: 30 }, (_, i) =>
      entry(`idle${i}`, 0, { bestDay: 0, lastFinishedAt: null }),
    )
    const ranked = rankLeague([...idle, ...league(30)], 'silver')
    const outcomes = ranked.map((r) => r.outcome)
    expect(outcomes.filter((o) => o === 'promoted')).toHaveLength(7)
    expect(outcomes.slice(25, 30)).toEqual(Array(5).fill('relegated'))
    expect(outcomes.slice(30)).toEqual(Array(30).fill('stayed'))
    // The way out of the drop zone is past the last player above it, not one below who hasn't played.
    const rows = ranked.map((r) => ({ ...r, username: r.id, you: r.id === 'p29' }))
    expect(leagueTarget(rows)).toMatchObject({ kind: 'escape', safety: 6 })
  })

  it.each([
    [1, [0, 0]],
    [2, [0, 0]],
    [3, [1, 0]],
    [6, [1, 1]],
    [15, [3, 2]],
    [30, [7, 5]],
    [LEAGUE_SIZE, [23, 16]],
  ])('a silver league of %i moves %j up and down', (n, expected) => {
    expect(moved(n, 'silver')).toEqual(expected)
  })

  it('nobody leaves the top upwards or the bottom downwards', () => {
    expect(moved(30, 'diamond')).toEqual([0, 5])
    expect(moved(30, 'bronze')).toEqual([7, 0])
    expect(leagueZones(30, 'gold')).toEqual({ promoted: 7, relegated: 5 })
  })

  it('0 points is never promoted, even in first place', () => {
    const ranked = rankLeague([entry('a', 0), entry('b', 0), entry('c', 0)], 'silver')
    expect(ranked.map((r) => r.outcome)).toEqual(['stayed', 'stayed', 'stayed'])
  })

  it('tiers move one step and stop at the ends', () => {
    expect(nextLeagueTier('bronze', 'promoted')).toBe('silver')
    expect(nextLeagueTier('gold', 'relegated')).toBe('silver')
    expect(nextLeagueTier('gold', 'stayed')).toBe('gold')
    expect(nextLeagueTier('diamond', 'promoted')).toBe('diamond')
    expect(nextLeagueTier('bronze', 'relegated')).toBe('bronze')
  })
})

describe('weeks held for review (ADR-0024 §3)', () => {
  it('a held player keeps the place and stays put, and the next player moves up instead', () => {
    const entries = Array.from({ length: 30 }, (_, i) => entry(`p${i + 10}`, 100 - i))
    const ranked = rankLeague(entries, 'silver', new Set(['p10', 'p39']))
    expect(ranked[0]).toMatchObject({ id: 'p10', rank: 1, outcome: 'stayed' })
    expect(ranked.filter((r) => r.outcome === 'promoted').map((r) => r.rank)).toEqual([
      2, 3, 4, 5, 6, 7, 8,
    ])
    expect(ranked.filter((r) => r.outcome === 'relegated').map((r) => r.rank)).toEqual([
      25, 26, 27, 28, 29,
    ])
  })
})

describe('order and ties (ADR-0019 §3)', () => {
  it('points, then best day, then who finished first, then a stable id', () => {
    const ranked = rankLeague(
      [
        entry('late', 100, { bestDay: 60, lastFinishedAt: 9 }),
        entry('b', 100, { bestDay: 60, lastFinishedAt: 5 }),
        entry('a', 100, { bestDay: 60, lastFinishedAt: 5 }),
        entry('unplayed', 0, { lastFinishedAt: null }),
        entry('best-day', 100, { bestDay: 90, lastFinishedAt: 9 }),
        entry('most', 120, { bestDay: 40, lastFinishedAt: 9 }),
      ],
      'bronze',
    )
    expect(ranked.map((r) => r.id)).toEqual(['most', 'best-day', 'a', 'b', 'late', 'unplayed'])
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6])
  })
})

describe('difficulty boards (ADR-0019 §7)', () => {
  it('ranks by points, then best day, then who finished first, then id, with no outcome', () => {
    const ranked = rankBoard([
      entry('d', 50, { bestDay: 30, lastFinishedAt: 9 }),
      entry('c', 50, { bestDay: 30, lastFinishedAt: 5 }),
      entry('b', 50, { bestDay: 40 }),
      entry('a', 60),
      entry('e', 0, { bestDay: 0, lastFinishedAt: null }),
    ])
    expect(ranked.map((r) => [r.id, r.rank])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
      ['d', 4],
      ['e', 5],
    ])
    expect(ranked[0]).not.toHaveProperty('outcome')
  })

  it('uses the same order as the league for the same numbers, and leaves its input alone', () => {
    const entries = league(12)
    const copy = [...entries]
    expect(rankBoard(entries).map((r) => r.id)).toEqual(
      rankLeague(entries, 'gold').map((r) => r.id),
    )
    expect(entries).toEqual(copy)
  })

  it('is empty for an empty league', () => {
    expect(rankBoard([])).toEqual([])
  })
})

describe('leagueTarget', () => {
  const row = (rank: number, points: number, outcome: LeagueOutcome, you = false) => ({
    rank,
    username: `P${rank}`,
    points,
    you,
    outcome,
  })
  // 3 up, 2 down, of 8.
  const table = (me: number) =>
    [
      row(1, 300, 'promoted'),
      row(2, 260, 'promoted'),
      row(3, 250, 'promoted'),
      row(4, 240, 'stayed'),
      row(5, 200, 'stayed'),
      row(6, 150, 'stayed'),
      row(7, 100, 'relegated'),
      row(8, 90, 'relegated'),
    ].map((r) => ({ ...r, you: r.rank === me }))

  it.each([
    [1, { kind: 'top', lead: 40 }],
    [3, { kind: 'promoting', cushion: 10 }],
    [4, { kind: 'climb', pass: { name: 'P3', points: 11 }, promotion: 11 }],
    [6, { kind: 'climb', pass: { name: 'P5', points: 51 }, promotion: 101 }],
    [7, { kind: 'escape', pass: { name: 'P6', points: 51 }, safety: 51 }],
    [8, { kind: 'escape', pass: { name: 'P7', points: 11 }, safety: 61 }],
  ])('rank %i', (me, want) => {
    expect(leagueTarget(table(me))).toEqual(want)
  })

  it('needs at least a point to pass an equal score', () => {
    const rows = [row(1, 50, 'stayed'), row(2, 50, 'stayed', true)]
    expect(leagueTarget(rows)).toEqual({
      kind: 'climb',
      pass: { name: 'P1', points: 1 },
      promotion: null,
    })
  })

  it('is about first place where nobody moves (ADR-0049)', () => {
    expect(leagueTarget([row(1, 50, 'stayed', true), row(2, 30, 'stayed')])).toEqual({
      kind: 'top',
      lead: 20,
    })
    expect(leagueTarget([row(1, 50, 'stayed', true)])).toEqual({
      kind: 'climb',
      pass: null,
      promotion: null,
    })
  })

  it('moves nobody when told to', () => {
    const outcomes = rankLeague(league(30), 'silver', new Set(), false).map((r) => r.outcome)
    expect(new Set(outcomes)).toEqual(new Set(['stayed']))
  })

  it('is null when the player is not in the table', () => {
    expect(leagueTarget(table(0))).toBeNull()
  })
})

describe('views beyond the week (ADR-0037)', () => {
  const record = (id: string, over: Partial<LeagueRecord> = {}): LeagueRecord => ({
    id,
    todayPoints: 0,
    todayFinishedAt: null,
    totalPoints: 0,
    daysPlayed: 0,
    ...over,
  })
  const order = (view: LeagueRecordView, ...records: LeagueRecord[]) =>
    rankRecords(records, view).map((r) => [r.id, r.rank, r.value])

  it('today: points, then who finished first; a played 0 is ahead of not playing', () => {
    expect(
      order(
        'today',
        record('a-absent'),
        record('zero', { todayFinishedAt: 5 }),
        record('late', { todayPoints: 40, todayFinishedAt: 9 }),
        record('early', { todayPoints: 40, todayFinishedAt: 3 }),
      ),
    ).toEqual([
      ['early', 1, 40],
      ['late', 2, 40],
      ['zero', 3, 0],
      ['a-absent', 4, 0],
    ])
  })

  it('average: per day played, one decimal, and more days settle a tie; no days is 0', () => {
    expect(
      order(
        'average',
        record('none'),
        record('once', { totalPoints: 50, daysPlayed: 1 }),
        record('often', { totalPoints: 150, daysPlayed: 3 }),
        record('third', { totalPoints: 100, daysPlayed: 3 }),
      ),
    ).toEqual([
      ['often', 1, 50],
      ['once', 2, 50],
      ['third', 3, 33.3],
      ['none', 4, 0],
    ])
  })

  it('all time: total points, so playing more counts', () => {
    expect(
      order(
        'allTime',
        record('once', { totalPoints: 90, daysPlayed: 1 }),
        record('often', { totalPoints: 100, daysPlayed: 5 }),
      ),
    ).toEqual([
      ['often', 1, 100],
      ['once', 2, 90],
    ])
  })
})

describe("Home's league card between two weeks (ADR-0047)", () => {
  const line = (over: object) =>
    leagueLine({
      features: async () => ({ leagues: true, signIn: [] }),
      league: async () =>
        ({
          status: 'waiting',
          reason: 'placing',
          tier: 'gold',
          week: {
            firstDate: '2027-01-04',
            lastDate: '2027-01-10',
            endsAt: '2027-01-11T00:00:00.000Z',
          },
          lastWeek: null,
          ...over,
        }) as LeagueView,
    })

  it.each([
    [
      { resultsAt: '2027-01-04T00:15:00.000Z' },
      "Adding up last week's results. Your points are safe.",
    ],
    [{}, 'Finding your place. Your points are safe.'],
    [{ reason: 'play' }, "Play a Daily to enter this week's league."],
    [
      { reason: 'play', resultsAt: '2027-01-04T00:15:00.000Z' },
      "Play a Daily to enter this week's league.",
    ],
  ])('%j stays, and says what is happening', async (over, target) => {
    expect(await line(over)).toEqual({ place: 'Gold League', target })
  })

  it('asks someone on the table to play when they have not yet', async () => {
    const standings = [
      { rank: 1, username: 'Ada', avatarId: 'default', points: 9, daysPlayed: 1, you: false },
      { rank: 2, username: 'Bo', avatarId: 'default', points: 0, daysPlayed: 0, you: true },
    ].map((s) => ({ ...s, outcome: 'stayed' }))
    expect(await line({ status: 'active', standings })).toEqual({
      place: '2nd in Gold League',
      target: 'Play a Daily to get your first points this week.',
    })
  })

  it('is not there for someone outside leagues', async () => {
    expect(await line({ status: 'not-joined', username: 'Bo' })).toBeNull()
  })
})

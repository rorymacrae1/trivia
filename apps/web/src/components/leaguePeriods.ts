import type { LeagueRecords } from '@t10/contracts'

export type RecordId = keyof LeagueRecords
/** `season` is the league week: the API's name for it, from when it was a month. */
export type PeriodId = 'season' | RecordId
/** The week, Monday to Sunday, is the only view that moves anyone (ADR-0046); in a private league nobody moves (ADR-0040). */
export const PERIODS: { id: PeriodId; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'season', label: 'Weekly' },
  { id: 'allTime', label: 'All time' },
  { id: 'average', label: 'Average per day' },
]

/** Whose points a view ranks by: all of them, or one difficulty's. */
export type LevelId = 'overall' | 'easy' | 'medium' | 'hard'
export const LEVELS: { id: LevelId; label: string }[] = [
  { id: 'overall', label: 'Overall' },
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
]
/** "Easy", or null for Overall, which needs no saying. */
export const levelName = (level: LevelId): string | null =>
  level === 'overall' ? null : (LEVELS.find((l) => l.id === level)?.label ?? null)

const pointsOf = (level: LevelId) => {
  const name = levelName(level)
  return name === null ? 'points' : `${name} points`
}

export const weekCaption = (level: LevelId) =>
  `Players in your league, highest ${pointsOf(level)} first`

export const RECORD_TEXT: Record<
  RecordId,
  {
    caption: (level: LevelId) => string
    unit: string
    shown?: (value: number) => string
    detail?: (daysPlayed: number) => string
  }
> = {
  today: {
    caption: (l) => `Players in your league, highest ${pointsOf(l)} in today's Daily first`,
    unit: 'Points today',
    detail: (n) => (n === 0 ? 'Not played yet' : 'Played today'),
  },
  allTime: {
    caption: (l) => `Players in your league, highest ${pointsOf(l)} of all time first`,
    unit: 'Points of all time',
  },
  average: {
    caption: (l) => `Players in your league, highest average ${pointsOf(l)} per day first`,
    unit: 'Average points per day',
    shown: (v) => v.toFixed(1),
  },
}

/** How a view counts. `joined`: what points count from, which differs in a private league (ADR-0040). */
export function periodNote(period: PeriodId, level: LevelId, joined: 'leagues' | 'this league') {
  const name = levelName(level)
  switch (period) {
    case 'today':
      return name === null
        ? "Points from today's Daily. Level on points? Whoever finished first."
        : `${name} points from today's Daily.`
    case 'season':
      return `${name ?? 'Daily'} points this week. Everyone starts again on Monday.`
    case 'allTime':
      return `Every ${name ?? 'Daily'} point since each player joined ${joined}.`
    case 'average':
      return name === null
        ? `Daily points per day played since joining ${joined}. Days off don't count against you.`
        : `${name} points per day ${name} was played since joining ${joined}. Days off don't count against you.`
  }
}

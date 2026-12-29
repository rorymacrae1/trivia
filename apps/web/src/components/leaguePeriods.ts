import type { LeagueRecords } from '@t10/contracts'

export type RecordId = keyof LeagueRecords
export type PeriodId = 'season' | RecordId
/** The season is a calendar month and the only view that moves anyone (ADR-0037); in a private league nobody moves (ADR-0040). */
export const PERIODS: { id: PeriodId; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'season', label: 'This season' },
  { id: 'allTime', label: 'All time' },
  { id: 'average', label: 'Average per day' },
]

export const RECORD_TEXT: Record<
  RecordId,
  {
    caption: string
    unit: string
    shown?: (value: number) => string
    detail?: (daysPlayed: number) => string
  }
> = {
  today: {
    caption: "Players in your league, highest points in today's Daily first",
    unit: 'Points today',
    detail: (n) => (n === 0 ? 'Not played yet' : 'Played today'),
  },
  allTime: {
    caption: 'Players in your league, highest points of all time first',
    unit: 'Points of all time',
  },
  average: {
    caption: 'Players in your league, highest average points per day first',
    unit: 'Average points per day',
    shown: (v) => v.toFixed(1),
  },
}

/** How each view counts, in the main league. */
export const RECORD_NOTE: Record<RecordId, string> = {
  today: "Points from today's Daily. Level on points? Whoever finished first.",
  allTime: 'Every Daily point since each player joined leagues.',
  average: "Daily points per day played since joining leagues. Days off don't count against you.",
}

/** The same in a private league (ADR-0040), where points count from the day each player joined it. */
export const PRIVATE_NOTE: Record<PeriodId, string> = {
  today: RECORD_NOTE.today,
  season: 'Daily points this month. Everyone starts again on the 1st.',
  allTime: 'Every Daily point since each player joined this league.',
  average:
    "Daily points per day played since joining this league. Days off don't count against you.",
}

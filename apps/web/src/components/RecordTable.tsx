import type { PrivateLeagueStanding } from '@t10/contracts'
import { LeagueTable } from './LeagueTable'
import { RECORD_TEXT, type LevelId, type RecordId } from './leaguePeriods'

/** The league over a period that moves nobody: without going up or down. */
export function RecordTable({
  rows,
  view,
  level = 'overall',
}: {
  rows: readonly PrivateLeagueStanding[]
  view: RecordId
  level?: LevelId
}) {
  const { caption, unit, shown, detail } = RECORD_TEXT[view]
  return (
    <LeagueTable
      caption={caption(level)}
      unit={unit}
      standings={rows.map(({ value, ...row }) => ({
        ...row,
        points: value,
        ...(shown && { shown: shown(value) }),
        ...(detail && { detail: detail(row.daysPlayed) }),
      }))}
    />
  )
}

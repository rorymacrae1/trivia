import type { LeagueRecordStanding } from '@t10/contracts'
import { LeagueTable } from './LeagueTable'
import { RECORD_TEXT, type RecordId } from './leaguePeriods'

/** The league over a period that moves nobody: without going up or down. */
export function RecordTable({
  rows,
  view,
}: {
  rows: readonly LeagueRecordStanding[]
  view: RecordId
}) {
  const { caption, unit, shown, detail } = RECORD_TEXT[view]
  return (
    <LeagueTable
      caption={caption}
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

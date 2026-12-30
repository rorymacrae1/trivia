import { PERIODS, type PeriodId } from './leaguePeriods'
import { SegmentedPicker } from './SegmentedPicker'

/** Which days a league table counts. */
export function PeriodPicker({
  period,
  onChange,
}: {
  period: PeriodId
  onChange: (period: PeriodId) => void
}) {
  return (
    <SegmentedPicker
      label="Rank players by"
      name="league-period"
      options={PERIODS}
      value={period}
      onChange={onChange}
    />
  )
}

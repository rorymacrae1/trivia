import { PERIODS, type PeriodId } from './leaguePeriods'
import { SegmentedPicker } from './SegmentedPicker'

/** Which days a league table counts. */
export function PeriodPicker({
  period,
  week = 'Weekly',
  onChange,
}: {
  period: PeriodId
  /** What the week is called, when it isn't this one. */
  week?: string
  onChange: (period: PeriodId) => void
}) {
  return (
    <SegmentedPicker
      label="Rank players by"
      name="league-period"
      options={PERIODS.map((p) => (p.id === 'season' ? { ...p, label: week } : p))}
      value={period}
      onChange={onChange}
    />
  )
}

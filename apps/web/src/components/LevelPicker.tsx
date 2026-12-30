import { LEVELS, type LevelId } from './leaguePeriods'
import { SegmentedPicker } from './SegmentedPicker'

/** Whose points a league table ranks by: every difficulty's, or one. */
export function LevelPicker({
  level,
  onChange,
}: {
  level: LevelId
  onChange: (level: LevelId) => void
}) {
  return (
    <SegmentedPicker
      label="Show points from"
      name="league-level"
      options={LEVELS}
      value={level}
      onChange={onChange}
    />
  )
}

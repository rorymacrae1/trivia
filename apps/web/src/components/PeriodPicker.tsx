import { PERIODS, type PeriodId } from './leaguePeriods'
import styles from './PeriodPicker.module.css'

/** Which days a league table counts. */
export function PeriodPicker({
  period,
  onChange,
}: {
  period: PeriodId
  onChange: (period: PeriodId) => void
}) {
  return (
    <div className={styles.periods} role="radiogroup" aria-label="Rank players by">
      {PERIODS.map((p) => (
        <label key={p.id} className={styles.period}>
          <input
            type="radio"
            name="league-period"
            checked={period === p.id}
            onChange={() => onChange(p.id)}
          />
          <span>{p.label}</span>
        </label>
      ))}
    </div>
  )
}

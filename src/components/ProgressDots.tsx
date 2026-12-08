import { cx } from './cx'
import styles from './ProgressDots.module.css'

export type DotStatus = 'hit' | 'miss' | 'current' | 'todo'

interface Props {
  statuses: DotStatus[]
  label: string
  className?: string
}

export function ProgressDots({ statuses, label, className }: Props) {
  const current = Math.max(1, statuses.findIndex((s) => s === 'current') + 1)
  return (
    <div
      className={cx(styles.dots, className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={statuses.length}
      aria-valuenow={current}
      aria-valuetext={`${label}, ${current} of ${statuses.length}`}
    >
      {statuses.map((s, i) => (
        <span key={i} className={cx(styles.dot, styles[s])} />
      ))}
    </div>
  )
}

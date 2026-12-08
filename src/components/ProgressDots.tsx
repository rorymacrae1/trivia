import { cx } from './cx'
import styles from './ProgressDots.module.css'

export type DotStatus = 'hit' | 'miss' | 'current' | 'todo' | 'skipped'

interface Props {
  statuses: DotStatus[]
  label: string
  className?: string
  /** Makes the list a per-question nav; only skipped dots become buttons. */
  onSelect?: (index: number) => void
}

const STATE_TEXT: Record<DotStatus, string> = {
  hit: 'answered, scored',
  miss: 'answered, no points',
  current: 'current',
  todo: 'not answered yet',
  skipped: 'skipped',
}

export function ProgressDots({ statuses, label, className, onSelect }: Props) {
  if (onSelect) {
    return (
      <nav aria-label="Questions" className={className}>
        <ol className={styles.nav}>
          {statuses.map((s, i) => {
            const dot = <span className={cx(styles.dot, styles[s])} aria-hidden="true" />
            return (
              <li key={i}>
                {s === 'skipped' ? (
                  <button
                    type="button"
                    className={cx(styles.target, styles.button)}
                    aria-label={`Question ${i + 1}, skipped, go back`}
                    onClick={() => onSelect(i)}
                  >
                    {dot}
                  </button>
                ) : (
                  <span
                    className={styles.target}
                    role="img"
                    aria-label={`Question ${i + 1}, ${STATE_TEXT[s]}`}
                    aria-current={s === 'current' ? 'step' : undefined}
                  >
                    {dot}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </nav>
    )
  }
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

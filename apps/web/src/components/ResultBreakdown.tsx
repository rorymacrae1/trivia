import { roundBreakdown, type RoundResult } from '@t10/domain'
import { formatDuration } from '../lib/format'
import { Icon, type IconName } from './Icon'
import styles from './ResultBreakdown.module.css'

const ITEMS: { key: 'correct' | 'incorrect' | 'skipped'; label: string; icon: IconName }[] = [
  { key: 'correct', label: 'Correct', icon: 'check' },
  { key: 'incorrect', label: 'Incorrect', icon: 'close' },
  { key: 'skipped', label: 'Skipped', icon: 'skip' },
]

/** Counts and time taken. Each count has its own icon and word, so colour is never the only signal. */
export function ResultBreakdown({ result }: { result: RoundResult }) {
  const b = roundBreakdown(result)
  return (
    <dl className={styles.list}>
      {ITEMS.map((item) => (
        <div key={item.key} className={`${styles.item} ${styles[item.key]}`}>
          <dt className={styles.label}>
            <Icon name={item.icon} size={16} />
            {item.label}
          </dt>
          <dd className={styles.value}>{b[item.key]}</dd>
        </div>
      ))}
      <div className={`${styles.item} ${styles.time}`}>
        <dt className={styles.label}>Time taken</dt>
        <dd className={styles.value}>
          {formatDuration(b.elapsedMs)}
          <span className={styles.note}>
            {b.untimed || result.durationMs === null
              ? 'Relaxed, untimed'
              : `of ${formatDuration(result.durationMs)}`}
          </span>
        </dd>
      </div>
    </dl>
  )
}

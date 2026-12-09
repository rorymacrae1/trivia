import { cx } from './cx'
import styles from './RankBadge.module.css'

interface Props {
  rank: number
  highlight?: boolean
  className?: string
}

export function RankBadge({ rank, highlight, className }: Props) {
  return (
    <span
      role="img"
      aria-label={`Position ${rank}`}
      className={cx(styles.badge, highlight && styles.highlight, className)}
    >
      <span aria-hidden="true">{rank}</span>
    </span>
  )
}

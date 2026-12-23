import { Link } from 'react-router'
import type { RoundMode } from '@t10/domain'
import type { HistoryRow } from '../data/views/types'
import { formatDate, formatDuration } from '../lib/format'
import { Chip } from './Chip'
import styles from './RoundHistoryList.module.css'

const MODE: Record<RoundMode, string> = {
  daily: 'Daily',
  catchup: 'Catch-up',
  unlimited: 'Unlimited',
}

function Row({ row }: { row: HistoryRow }) {
  const mode = MODE[row.mode]
  const difficulty = row.difficulty.charAt(0).toUpperCase() + row.difficulty.slice(1)
  const body = (
    <>
      <span className={styles.title}>
        {mode} · {difficulty}
      </span>
      <span className={styles.score}>
        {row.score} / {row.maxScore}
      </span>
      <span className={styles.meta}>
        <span>{formatDate(row.dateKey)}</span>
        <span aria-hidden="true">·</span>
        <span>{formatDuration(row.elapsedMs)}</span>
        {row.timing === 'relaxed' ? <Chip tone="purple">Relaxed, untimed</Chip> : null}
      </span>
    </>
  )
  return (
    <li>
      {row.href ? (
        <Link to={row.href} className={styles.row}>
          {body}
        </Link>
      ) : (
        <div className={styles.row}>{body}</div>
      )}
    </li>
  )
}

export function RoundHistoryList({ entries }: { entries: readonly HistoryRow[] }) {
  return (
    <ul className={styles.list} aria-label="Round history">
      {entries.map((e) => (
        <Row key={e.key} row={e} />
      ))}
    </ul>
  )
}

import { Link } from 'react-router'
import { roundBreakdown, type HistoryEntry } from '@t10/domain'
import { formatDate, formatDuration } from '../lib/format'
import { Chip } from './Chip'
import styles from './RoundHistoryList.module.css'

function Row({ entry }: { entry: HistoryEntry }) {
  const { result, dateKey } = entry
  const { elapsedMs } = roundBreakdown(result)
  const mode = result.mode === 'daily' ? 'Daily' : 'Unlimited'
  const difficulty = result.difficulty.charAt(0).toUpperCase() + result.difficulty.slice(1)
  const body = (
    <>
      <span className={styles.title}>
        {mode} · {difficulty}
      </span>
      <span className={styles.score}>
        {result.score} / {result.maxScore}
      </span>
      <span className={styles.meta}>
        <span>{formatDate(dateKey)}</span>
        <span aria-hidden="true">·</span>
        <span>{formatDuration(elapsedMs)}</span>
        {result.timing === 'relaxed' ? <Chip tone="purple">Relaxed, untimed</Chip> : null}
      </span>
    </>
  )
  return (
    <li>
      {entry.hasResultsPage ? (
        <Link to={`/play/${result.roundId}/results/${result.startedAt}`} className={styles.row}>
          {body}
        </Link>
      ) : (
        <div className={styles.row}>{body}</div>
      )}
    </li>
  )
}

export function RoundHistoryList({ entries }: { entries: readonly HistoryEntry[] }) {
  return (
    <ul className={styles.list} aria-label="Round history">
      {entries.map((e) => (
        <Row key={`${e.result.roundId}-${e.result.startedAt}`} entry={e} />
      ))}
    </ul>
  )
}

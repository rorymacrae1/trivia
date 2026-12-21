import type { PercentileHistory } from '@t10/contracts'
import { Card } from './Card'
import { formatDate } from '../lib/format'
import styles from './PercentileTrend.module.css'

type Day = PercentileHistory['days'][number]

export function trendSummary(days: readonly Day[]): string {
  const placed = days.filter((d) => d.topPercent !== null)
  const latest = placed[0]
  if (!latest || latest.topPercent === null) return ''
  const best = Math.min(...placed.map((d) => d.topPercent ?? 100))
  const n = placed.length
  return (
    `Latest: top ${latest.topPercent}% (${formatDate(latest.date)}). ` +
    (n > 1 ? `Best of your last ${n} Dailies: top ${best}%.` : 'One Daily so far.')
  )
}

/**
 * The player's placement over their final Daily days (ADR-0017 §9): "better than N% of players", oldest to newest.
 * Days with fewer than 50 finishers have no percentile and are left out. Renders nothing without one.
 */
export function PercentileTrend({ days, className }: { days: readonly Day[]; className?: string }) {
  const placed = days.filter((d) => d.beatPercent !== null).reverse() // oldest first
  if (placed.length === 0) return null
  const summary = trendSummary(days)
  const W = 300
  const H = 100
  const x = (i: number) => (placed.length === 1 ? W / 2 : 8 + (i * (W - 16)) / (placed.length - 1))
  const y = (d: Day) => H - 6 - ((d.beatPercent ?? 0) / 100) * (H - 12)

  return (
    <Card as="div" className={className}>
      <div className={styles.trend}>
        <p className={styles.summary}>{summary}</p>
        <div className={styles.plot}>
          <svg
            className={styles.chart}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Percentile over your last ${placed.length} Dailies, higher is better. ${summary}`}
          >
            <line className={styles.mid} x1="0" x2={W} y1={H / 2} y2={H / 2} />
            {placed.length > 1 ? (
              <polyline
                className={styles.line}
                points={placed.map((d, i) => `${x(i)},${y(d)}`).join(' ')}
              />
            ) : null}
            {placed.map((d, i) => (
              <circle key={d.date} className={styles.dot} cx={x(i)} cy={y(d)} r="4" />
            ))}
          </svg>
          <p className={styles.axis} aria-hidden="true">
            {placed.length > 1 ? <span>{formatDate(placed[0]?.date ?? '')}</span> : null}
            <span>Higher is better</span>
            {placed.length > 1 ? (
              <span>{formatDate(placed[placed.length - 1]?.date ?? '')}</span>
            ) : null}
          </p>
        </div>
        <details className={styles.details}>
          <summary>Show the numbers</summary>
          <table className={styles.table}>
            <caption className={styles.caption}>Your Daily placements</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Score</th>
                <th scope="col">Placed</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <th scope="row">{formatDate(d.date)}</th>
                  <td>{d.score} / 180</td>
                  <td>{d.topPercent === null ? 'Not enough players' : `Top ${d.topPercent}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </Card>
  )
}

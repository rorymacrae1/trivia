import type { ScoreDistribution } from '@t10/contracts'
import { binBuckets, MIN_COHORT } from '@t10/domain'
import { cx } from './cx'
import { Card } from './Card'
import styles from './ScoreCurve.module.css'

const MAX_BARS = 30

/** What the curve says in words: also the chart's accessible name, so the chart is never the only carrier. */
export function curveSummary({ you, difficulty }: ScoreDistribution): string {
  if (!you) return ''
  const what = difficulty === 'combined' ? 'this Daily' : `this ${difficulty} round`
  if (you.beatPercent === null || you.topPercent === null) {
    return `The score curve appears once ${MIN_COHORT} players have finished ${what}.`
  }
  const about = you.detail === 'banded' ? 'about ' : ''
  return `You scored ${you.score}: better than ${about}${you.beatPercent}% of players.`
}

interface Props {
  distribution: ScoreDistribution
  className?: string
}

/**
 * Where the player placed among everyone who played that Daily (ADR-0017): a histogram of anonymous counts with
 * the player's own bar marked. Shown only once the server says the player has finished (`you` is set).
 */
export function ScoreCurve({ distribution, className }: Props) {
  const { you, buckets, max } = distribution
  if (!you) return null
  const summary = curveSummary(distribution)
  const bars = buckets ? binBuckets(buckets, MAX_BARS) : null
  const width = Math.ceil((max + 1) / MAX_BARS)
  const mine = Math.floor(you.score / width)
  const peak = bars ? Math.max(1, ...bars) : 1
  const range = (i: number) => {
    const lo = i * width
    const hi = Math.min(max, lo + width - 1)
    return lo === hi ? `${lo}` : `${lo}–${hi}`
  }

  return (
    <Card as="section" className={cx(styles.curve, className)} aria-labelledby="curve-title">
      <h2 id="curve-title" className={styles.title}>
        How you compare
      </h2>
      {you.topPercent !== null ? (
        <p className={styles.top}>
          Top <strong>{you.topPercent}%</strong>
        </p>
      ) : null}
      <p className={styles.summary}>{summary}</p>
      {bars ? (
        <>
          <svg
            className={styles.chart}
            viewBox={`0 0 ${bars.length * 10} 100`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Histogram of scores. ${summary}`}
          >
            {bars.map((n, i) => {
              const h = n === 0 ? 0 : Math.max(2, (n / peak) * 96)
              return (
                <rect
                  key={i}
                  className={i === mine ? styles.you : styles.bar}
                  x={i * 10 + 1}
                  y={100 - h}
                  width={8}
                  height={h}
                />
              )
            })}
          </svg>
          <p className={styles.axis} aria-hidden="true">
            <span>0</span>
            <span>{max}</span>
          </p>
          <details className={styles.details}>
            <summary>Show the numbers</summary>
            <table className={styles.table}>
              <caption className={styles.caption}>Players by score</caption>
              <thead>
                <tr>
                  <th scope="col">Score</th>
                  <th scope="col">Players</th>
                </tr>
              </thead>
              <tbody>
                {bars.map((n, i) => (
                  <tr key={i} aria-current={i === mine ? 'true' : undefined}>
                    <th scope="row">
                      {range(i)}
                      {i === mine ? ' (you)' : ''}
                    </th>
                    <td>{n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : null}
    </Card>
  )
}

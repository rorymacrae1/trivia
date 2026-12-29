import { useId } from 'react'
import type { ScoreDistribution } from '@t10/contracts'
import { binBuckets, curveEnd, curveSpread, smoothBuckets } from '@t10/domain'
import { cx } from './cx'
import { Card } from './Card'
import styles from './ScoreCurve.module.css'

/** The most rows in the table of numbers. */
const MAX_ROWS = 30
/** Scores are named under the curve this many points apart: the first that leaves at most `MAX_TICK_GAPS` gaps. */
const TICK_STEPS = [5, 10, 20, 30]
const MAX_TICK_GAPS = 6
/** A score named closer than this to the player's own (as a share of the width) makes way for "You". */
const TICK_CLEARANCE = 0.09

/** What the curve says in words: also the chart's accessible name, so the chart is never the only carrier. */
export function curveSummary({ you, difficulty, minCohort }: ScoreDistribution): string {
  if (!you) return ''
  const what = difficulty === 'combined' ? 'this Daily' : `this ${difficulty} round`
  if (you.beatPercent === null || you.topPercent === null) {
    return `The score curve appears once ${minCohort} players have finished ${what}.`
  }
  const about = you.detail === 'banded' ? 'about ' : ''
  return `You scored ${you.score}: better than ${about}${you.beatPercent}% of players.`
}

/** A path through every height, one unit apart, bending evenly at each (a Catmull-Rom spline). */
function smoothPath(heights: readonly number[]): string {
  const y = (i: number) => heights[Math.min(heights.length - 1, Math.max(0, i))] ?? 100
  const bends = heights.slice(1).map((end, i) => {
    const out = y(i) + (end - y(i - 1)) / 6
    const back = end - (y(i + 2) - y(i)) / 6
    return `C${(i + 1 / 3).toFixed(2)} ${out.toFixed(2)} ${(i + 2 / 3).toFixed(2)} ${back.toFixed(2)} ${i + 1} ${end.toFixed(2)}`
  })
  return [`M0 ${y(0).toFixed(2)}`, ...bends].join(' ')
}

interface Props {
  distribution: ScoreDistribution
  className?: string
}

/**
 * Where the player placed among everyone who played that Daily (ADR-0017): a smooth curve of anonymous counts with
 * the player marked on it. Shown only once the server says the player has finished (`you` is set).
 */
export function ScoreCurve({ distribution, className }: Props) {
  const fillId = useId()
  const { you } = distribution
  if (!you) return null
  // Up to a little above the best score, not the most anyone could get.
  const max = distribution.buckets ? curveEnd(distribution.buckets, you.score) : distribution.max
  const buckets = distribution.buckets?.slice(0, max + 1)
  const summary = curveSummary(distribution)
  const rows = buckets ? binBuckets(buckets, MAX_ROWS) : null
  const width = Math.ceil((max + 1) / MAX_ROWS)
  const mine = Math.floor(you.score / width)
  const curve = buckets ? smoothBuckets(buckets, curveSpread(buckets)) : null
  const peak = Math.max(...(curve ?? []), Number.MIN_VALUE)
  // The chart's units: one across per point scored, 100 tall with the peak just under the top.
  const heights = curve?.map((v) => 100 - (v / peak) * 96)
  const line = heights ? smoothPath(heights) : null
  const top = (heights?.[you.score] ?? 100).toFixed(2)
  const at = (score: number) => ({ left: `${(score / max) * 100}%` })
  const step = TICK_STEPS.find((s) => max / s <= MAX_TICK_GAPS) ?? max
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => step * i).filter(
    (tick) => Math.abs(tick - you.score) / max >= TICK_CLEARANCE,
  )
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
      {rows && line ? (
        <>
          <div className={styles.plot}>
            <svg
              className={styles.chart}
              viewBox={`0 0 ${max} 100`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`Curve of everyone's scores. ${summary}`}
            >
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" className={styles.fillTop} />
                  <stop offset="1" className={styles.fillBottom} />
                </linearGradient>
              </defs>
              <g className={styles.shape}>
                <path d={`${line} V100 H0 Z`} fill={`url(#${fillId})`} />
                <path className={styles.line} d={line} data-testid="score-curve-line" />
              </g>
              <path className={styles.base} d={`M0 100 H${max}`} />
              <g className={styles.you} data-testid="score-curve-you">
                <path className={styles.stem} d={`M${you.score} 100 V${top}`} />
                {/* No length and round ends: a dot that stays round though the chart is stretched. */}
                <path className={styles.dot} d={`M${you.score} ${top} h0.001`} />
              </g>
            </svg>
            <div className={styles.axis} aria-hidden="true">
              {ticks.map((tick) => (
                <span key={tick} style={at(tick)}>
                  {tick}
                </span>
              ))}
              <strong style={at(you.score)}>You</strong>
            </div>
          </div>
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
                {rows.map((n, i) => (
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

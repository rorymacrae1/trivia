import { formatClock } from '../lib/format'
import { cx } from './cx'
import styles from './TimerRing.module.css'

const RADIUS = 46
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export type TimerState = 'normal' | 'amber' | 'red'

/** Amber from half the round, red for the last 10 seconds. */
export function timerState(remainingMs: number, totalMs: number): TimerState {
  const secs = Math.ceil(remainingMs / 1000)
  if (secs <= 10) return 'red'
  return remainingMs <= totalMs / 2 ? 'amber' : 'normal'
}

interface Props {
  remainingMs: number
  totalMs: number
  className?: string
  /** Below desktop width: the small pill (ring beside the time) instead of the full ring. */
  compact?: boolean
}

export function TimerRing({ remainingMs, totalMs, className, compact = false }: Props) {
  const state = timerState(remainingMs, totalMs)
  const fraction = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0
  const secs = Math.ceil(remainingMs / 1000)
  // One beat a second at the end. Two identical animations take turns, so each new second starts its own beat
  // and a stopped clock (the reveal) stops beating.
  const beat =
    state === 'red' && secs > 0 ? (secs % 2 ? styles.beatOdd : styles.beatEven) : undefined
  return (
    <div
      className={cx(styles.ring, styles[state], beat, compact && styles.compact, className)}
      data-state={state}
      data-compact={compact}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <circle className={styles.track} cx="50" cy="50" r={RADIUS} />
        <circle
          className={styles.value}
          cx="50"
          cy="50"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <span className={styles.time} role="timer" aria-label="Time remaining">
        {formatClock(remainingMs)}
      </span>
    </div>
  )
}

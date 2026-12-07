import { formatClock } from '../lib/format'
import { cx } from './cx'
import styles from './TimerRing.module.css'

const RADIUS = 46
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export type TimerState = 'normal' | 'amber' | 'red'

export function timerState(remainingMs: number): TimerState {
  const secs = Math.ceil(remainingMs / 1000)
  return secs <= 10 ? 'red' : secs <= 30 ? 'amber' : 'normal'
}

interface Props {
  remainingMs: number
  totalMs: number
  className?: string
}

export function TimerRing({ remainingMs, totalMs, className }: Props) {
  const state = timerState(remainingMs)
  const fraction = Math.min(1, Math.max(0, remainingMs / totalMs))
  return (
    <div className={cx(styles.ring, styles[state], className)} data-state={state}>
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

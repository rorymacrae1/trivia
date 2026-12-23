import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from './Button'
import styles from './Countdown.module.css'

export const COUNTDOWN_FROM = 3
const STEP_MS = 1000

interface Props {
  /** What is about to be played, e.g. "Daily · Hard". The countdown covers the intro, so it says it again. */
  label: string
  /** Called once, when the count ends or the player starts early. */
  onDone: () => void
  /** Backs out: nothing was started, so nothing is lost. */
  onCancel: () => void
}

/**
 * A short 3-2-1 before a round. It only counts on the client: the round (and its clock) is created by
 * `onDone`, so none of this time is ever taken from the player. It stays on screen once it has ended,
 * while the round is created, so the hand-off to the first question doesn't flash the Start button back.
 */
export function Countdown({ label, onDone, onCancel }: Props) {
  const [n, setN] = useState(COUNTDOWN_FROM)
  const [ended, setEnded] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  const fired = useRef(false)

  useEffect(() => {
    done.current = onDone
  })

  const finish = useCallback(() => {
    if (fired.current) return
    fired.current = true
    setEnded(true)
    done.current()
  }, [])

  // The Start button this replaces had focus; keep it on the screen's one control.
  useEffect(() => {
    wrap.current?.querySelector('button')?.focus()
  }, [])

  useEffect(() => {
    if (ended) return
    if (n === 0) {
      finish()
      return
    }
    const t = setTimeout(() => setN((x) => x - 1), STEP_MS)
    return () => clearTimeout(t)
  }, [n, ended, finish])

  const shown = Math.max(n, 1)
  return (
    <div
      className={styles.screen}
      ref={wrap}
      role="dialog"
      aria-modal="true"
      aria-label={`${label}: starting`}
    >
      <div className={styles.head} aria-hidden="true">
        <p className={styles.eyebrow}>{label}</p>
        <p className={styles.label}>First question in…</p>
      </div>
      <p className="sr-only" role="status">
        {ended ? 'Starting the round' : `First question in ${shown}`}
      </p>
      <div className={styles.dial} aria-hidden="true">
        <span key={shown} className={styles.num}>
          {shown}
        </span>
      </div>
      <div className={styles.start}>
        <Button variant="secondary" onClick={finish} disabled={ended}>
          Start now
        </Button>
        {ended ? null : (
          <Button variant="ghost" onClick={onCancel}>
            Not now
          </Button>
        )}
      </div>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { useBotBox } from '../hooks/useBotBox'
import { Button } from './Button'
import styles from './Countdown.module.css'
import { LOADING_AFTER_MS, Strands } from './Loading'

export const COUNTDOWN_FROM = 3
const STEP_MS = 1000
/** A start slower than this is explained, so nobody thinks the app has stopped (ADR-0053). */
export const SLOW_START_MS = 4_000

/** True once `on` has held for `ms`. */
export function useAfter(ms: number, on = true): boolean {
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    if (!on) return
    const t = setTimeout(() => setPassed(true), ms)
    return () => {
      clearTimeout(t)
      setPassed(false)
    }
  }, [ms, on])
  return passed
}

/**
 * Fills the screen while the round is on its way (ADR-0053). `running`: a round already under way, whose clock doesn't
 * wait for it.
 */
export function RoundWait({ label, running = false }: { label: string; running?: boolean }) {
  const slow = useAfter(SLOW_START_MS)
  const box = useBotBox()
  const wrap = useRef<HTMLDivElement>(null)
  // The button that led here is gone or switched off, so focus would fall back to the page underneath.
  useEffect(() => wrap.current?.focus(), [])
  return (
    <div
      className={styles.screen}
      ref={wrap}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`${label}: starting`}
    >
      <div className={styles.head}>
        <p className={styles.eyebrow}>{label}</p>
        <p className={styles.label}>Getting your questions…</p>
      </div>
      <div className={styles.wait} aria-hidden="true">
        <Strands className={styles.loop} />
      </div>
      <p className={styles.slow} role="status">
        {box
          ? 'Tick the box below to start.'
          : slow
            ? `This is taking longer than usual. We're still trying${running ? '.' : ", and you won't lose any game time."}`
            : null}
      </p>
    </div>
  )
}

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
 * `onDone`, so none of this time is ever taken from the player. Once it has ended it turns into `RoundWait` if the
 * round isn't there in a moment, so it neither flashes the Start button back nor sits on "1".
 */
export function Countdown({ label, onDone, onCancel }: Props) {
  const [n, setN] = useState(COUNTDOWN_FROM)
  const [ended, setEnded] = useState(false)
  const waiting = useAfter(LOADING_AFTER_MS, ended)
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

  if (waiting) return <RoundWait label={label} />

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

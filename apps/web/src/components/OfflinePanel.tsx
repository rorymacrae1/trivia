import { useEffect, useRef, useState } from 'react'
import { useOnline } from '../hooks/useOnline'
import { connection } from '../lib/connection'
import { prefersReducedMotion } from '../lib/motion'
import { Button } from './Button'
import { cx } from './cx'
import { drawKnot, TUG_EVERY_MS } from './knot'
import styles from './OfflinePanel.module.css'

/** How long "You're back online" stays: the knot pulls out, the sparks cross, and there is time to read it. */
export const BACK_MS = 2200
/** As long as `leave` in the stylesheet. */
export const LEAVE_MS = 320

const STRANDS = Array.from({ length: 10 }, (_, i) => `--rung-${10 - i}`)

function Knot({ back, tugs }: { back: boolean; tugs: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const backRef = useRef(back)
  const tuggedAt = useRef(-Infinity)
  const redraw = useRef<(() => void) | null>(null)

  useEffect(() => {
    backRef.current = back
    redraw.current?.()
  }, [back])
  useEffect(() => {
    if (tugs > 0) tuggedAt.current = performance.now()
  }, [tugs])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const css = getComputedStyle(canvas)
    const colours = STRANDS.map((r) => css.getPropertyValue(r).trim())
    const spark = css.getPropertyValue('--text').trim()
    const surface = css.getPropertyValue('--surface').trim()
    const paint = (ms: number, tug: number, since: number | null) => {
      const scale = Math.min(window.devicePixelRatio || 1, 2)
      const { clientWidth: width, clientHeight: height } = canvas
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      drawKnot(ctx, { width, height, ms, tug, back: since, colours, spark, surface })
    }

    if (prefersReducedMotion()) {
      // A still knot, and straight strands once the connection is back.
      const still = () => paint(0, Infinity, backRef.current ? 60_000 : null)
      redraw.current = still
      still()
      window.addEventListener('resize', still)
      return () => {
        redraw.current = null
        window.removeEventListener('resize', still)
      }
    }

    const start = performance.now()
    let backAt: number | null = null
    let frame = requestAnimationFrame(function draw() {
      const now = performance.now()
      if (backRef.current) backAt ??= now
      else {
        backAt = null
        if (now - Math.max(tuggedAt.current, start) > TUG_EVERY_MS) tuggedAt.current = now
      }
      paint(now - start, now - tuggedAt.current, backAt === null ? null : now - backAt)
      frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={ref} className={styles.knot} aria-hidden="true" />
}

type Phase = 'none' | 'offline' | 'back' | 'leaving'

/**
 * Says there is no connection, checks for one, and says when it is back. Rounds are scored on the server, so the
 * buttons that lead to one are off meanwhile (`needsConnection` in Button).
 */
export function OfflinePanel() {
  const online = useOnline()
  const [phase, setPhase] = useState<Phase>(online ? 'none' : 'offline')
  const [tugs, setTugs] = useState(0)
  const [asking, setAsking] = useState(false)
  const [stillNot, setStillNot] = useState(false)

  if (!online && phase !== 'offline') {
    setPhase('offline')
    setStillNot(false)
  }
  if (online && phase === 'offline') setPhase('back')

  useEffect(() => {
    if (phase !== 'back' && phase !== 'leaving') return
    const [next, after] =
      phase === 'back' ? (['leaving', BACK_MS] as const) : (['none', LEAVE_MS] as const)
    const t = setTimeout(() => setPhase(next), after)
    return () => clearTimeout(t)
  }, [phase])

  if (phase === 'none') return null
  const offline = phase === 'offline'

  const tryAgain = () => {
    setTugs((n) => n + 1)
    if (asking) return
    setAsking(true)
    setStillNot(false)
    void connection.check().then((reached) => {
      setAsking(false)
      setStillNot(!reached)
    })
  }

  return (
    <div className={cx(styles.panel, phase === 'leaving' && styles.leaving)} data-offline={phase}>
      <div className={styles.inner}>
        <Knot back={!offline} tugs={tugs} />
        <div className={styles.words}>
          <div role="status">
            <p className={styles.title}>{offline ? "You're offline" : "You're back online"}</p>
            <p className={styles.body}>
              {!offline
                ? 'All untangled. You can play again.'
                : stillNot
                  ? "Still no connection. We'll keep checking for you."
                  : navigator.onLine
                    ? "You're on a network, but the internet isn't getting through. You can play as soon as it does."
                    : 'You can play as soon as your connection is back.'}
            </p>
          </div>
          {offline ? (
            <Button variant="secondary" onClick={tryAgain} aria-disabled={asking}>
              {asking ? 'Checking…' : 'Try again'}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

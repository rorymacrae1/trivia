import { useEffect, useRef, useState } from 'react'
import { cx } from './cx'
import { drawTangle } from './tangle'
import styles from './Opening.module.css'

/** How long it plays before it may leave, with a beat to read the name. */
export const PLAY_MS = 1900
/** As long as `leave` in the stylesheet. */
export const LEAVE_MS = 320

const RUNGS = Array.from({ length: 10 }, (_, i) => `--rung-${10 - i}`)

/** Ten loose strands pull straight into ten ranks, and part to show the name. */
function Strands() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const css = getComputedStyle(canvas)
    const colours = RUNGS.map((r) => css.getPropertyValue(r).trim())
    const type = Number.parseFloat(css.fontSize)
    let start: number | null = null
    let frame = requestAnimationFrame(function draw(now) {
      start ??= now
      // Sharper than twice the CSS size can't be seen in motion, and costs frames on phones.
      const scale = Math.min(window.devicePixelRatio || 1, 2)
      const { clientWidth: width, clientHeight: height } = canvas
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      drawTangle(ctx, { width, height, type }, now - start, colours)
      if (now - start < PLAY_MS) frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return <canvas ref={ref} className={styles.strands} />
}

interface Props {
  /** False while the screen underneath is still loading; the name then stays up. */
  ready: boolean
  /** Called once, when it has left the screen. */
  onDone: () => void
}

/**
 * Covers the first screen while the app opens. Decoration only: the screen is already there underneath, for screen
 * readers too, and a tap or a key goes straight to it.
 */
export function Opening({ ready, onDone }: Props) {
  const [played, setPlayed] = useState(false)
  const [skipped, setSkipped] = useState(false)
  const leaving = skipped || (played && ready)

  useEffect(() => {
    const t = setTimeout(() => setPlayed(true), PLAY_MS)
    const skip = () => setSkipped(true)
    window.addEventListener('pointerdown', skip)
    window.addEventListener('keydown', skip)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', skip)
      window.removeEventListener('keydown', skip)
    }
  }, [])

  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(onDone, LEAVE_MS)
    return () => clearTimeout(t)
  }, [leaving, onDone])

  return (
    <div className={cx(styles.screen, leaving && styles.leaving)} data-opening aria-hidden="true">
      <div className={cx(styles.stage, played && !leaving && styles.waiting)}>
        <Strands />
        <span className={styles.name}>
          <span className={styles.ten}>Ten</span>gle
        </span>
      </div>
    </div>
  )
}

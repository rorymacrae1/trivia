import { useEffect, useRef } from 'react'
import { playCue } from '../lib/cues'
import { cx } from './cx'
import { drawFloor } from './tangle'
import styles from './Bust.module.css'

const RUNGS = Array.from({ length: 10 }, (_, i) => `--rung-${10 - i}`)
/** The strands pull straight this much faster than when the app opens. */
const PACE = 1.6
/** Just after the stylesheet's floor takes over from the drawn one (`lay`), so there is no gap between them. */
const LAID_MS = 1060

/** The opening's tangled strands, pulling straight into the floor. */
function Strands() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    const floor = canvas?.nextElementSibling
    if (!canvas || !ctx || !(floor instanceof HTMLElement)) return
    const css = getComputedStyle(canvas)
    const colours = RUNGS.map((r) => css.getPropertyValue(r).trim())
    const scale = Math.min(window.devicePixelRatio || 1, 2)
    let size = { width: 0, height: 0, top: 0, thick: 0 }
    let start: number | null = null
    let frame = requestAnimationFrame(function draw(now) {
      if (start === null) {
        start = now
        // Measured here, not in the effect: the sheet around it isn't open yet then, so nothing has a size.
        const { clientWidth: width, clientHeight: height } = canvas
        canvas.width = Math.round(width * scale)
        canvas.height = Math.round(height * scale)
        ctx.scale(scale, scale)
        size = { width, height, top: floor.offsetTop, thick: floor.offsetHeight }
      }
      if (now - start >= LAID_MS) return ctx.clearRect(0, 0, size.width, size.height)
      drawFloor(ctx, size, (now - start) * PACE, colours)
      frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return <canvas ref={ref} className={styles.strands} />
}

/**
 * A miss on Hard that took points (ADR-0035), played for a laugh: they land on a floor that turns out to be a
 * trapdoor, and a 0 springs up in their place. `still` shows only the 0. Decoration: the text around it says what
 * happened.
 */
export function Bust({ points, still }: { points: number; still: boolean }) {
  useEffect(() => playCue({ type: 'bust', still }), [still])
  return (
    <div className={cx(styles.bust, still && styles.still)} aria-hidden="true">
      {still ? null : (
        <>
          <Strands />
          <span className={cx(styles.floor, styles.left)} />
          <span className={cx(styles.floor, styles.leftDoor)} />
          <span className={cx(styles.floor, styles.rightDoor)} />
          <span className={cx(styles.floor, styles.right)} />
          <span className={cx(styles.number, styles.points)}>{points}</span>
        </>
      )}
      <span className={styles.number}>0</span>
    </div>
  )
}

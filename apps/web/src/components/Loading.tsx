import { useEffect, useState } from 'react'
import styles from './Loading.module.css'

/** A load quicker than this shows nothing, so the loop never flashes by. */
export const LOADING_AFTER_MS = 300

/** The ten strands side by side, the gold one outside. */
const STRANDS = Array.from({ length: 10 }, (_, i) => ({
  colour: `var(--rung-${10 - i})`,
  radius: 47 - i * 3.4,
}))

/** The app's loading mark. The caller's class sizes and spins it. */
export function Strands({ className }: { className: string | undefined }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
      {STRANDS.map(({ colour, radius }) => (
        <circle
          key={radius}
          cx="50"
          cy="50"
          r={radius}
          pathLength={60}
          strokeDasharray="50 10"
          style={{ stroke: colour }}
        />
      ))}
    </svg>
  )
}

/** What a screen shows while its data loads: the ten strands in five sixths of a circle, spinning. */
export function Loading() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShown(true), LOADING_AFTER_MS)
    return () => clearTimeout(t)
  }, [])

  // The status is there from the start, so a screen reader hears the word arrive in it.
  return (
    <div role="status" className={styles.loading}>
      {shown ? (
        <>
          <Strands className={styles.loop} />
          <p className={styles.text}>Loading…</p>
        </>
      ) : null}
    </div>
  )
}

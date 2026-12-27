import { useEffect, useState } from 'react'
import styles from './Loading.module.css'

/** A load quicker than this shows nothing, so the loop never flashes by. */
export const LOADING_AFTER_MS = 300

/** Six of the ten strands, side by side with the gold one outside: ten are too fine to read at this size. */
const STRANDS = [10, 8, 7, 5, 3, 1].map((rung, i) => ({
  colour: `var(--rung-${rung})`,
  radius: 47 - i * 5.8,
}))

/** What a screen shows while its data loads: six strands in three quarters of a circle, spinning. */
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
          <svg className={styles.loop} viewBox="0 0 100 100" aria-hidden="true">
            {STRANDS.map(({ colour, radius }) => (
              <circle
                key={radius}
                cx="50"
                cy="50"
                r={radius}
                pathLength={100}
                strokeDasharray="75 25"
                style={{ stroke: colour }}
              />
            ))}
          </svg>
          <p className={styles.text}>Loading…</p>
        </>
      ) : null}
    </div>
  )
}

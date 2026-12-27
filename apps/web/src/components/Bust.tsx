import { useEffect, type CSSProperties } from 'react'
import { playCue } from '../lib/cues'
import styles from './Bust.module.css'

const SHARDS = 20

/**
 * A miss on Hard that took points (ADR-0035), played for a laugh: they swell up in a balloon, it pops and a 0 bounces
 * in. `still` shows only the 0. Decoration: the text around it says what happened.
 */
export function Bust({ points, still }: { points: number; still: boolean }) {
  useEffect(() => playCue({ type: 'bust', still }), [still])
  return (
    <div className={styles.bust} aria-hidden="true">
      {still ? null : (
        <>
          <span className={styles.balloon}>{points}</span>
          <span className={styles.ring} />
          {Array.from({ length: SHARDS }, (_, i) => (
            <span
              key={i}
              className={styles.shard}
              style={
                {
                  '--turn': `${(i * 360) / SHARDS}deg`,
                  '--far': 0.7 + (i % 3) * 0.3,
                } as CSSProperties
              }
            />
          ))}
        </>
      )}
      <span className={still ? styles.zeroStill : styles.zero}>0</span>
    </div>
  )
}

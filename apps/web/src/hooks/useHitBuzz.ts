import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../lib/motion'

const BUZZ_MS = 30

/**
 * A short buzz when a Top 10 hit lands (phones that support it; iPhone Safari doesn't). Counts only new hits,
 * so reloading a round mid-way stays quiet. Off under reduced motion.
 */
export function useHitBuzz(hits: number) {
  const seen = useRef(hits)
  useEffect(() => {
    const fresh = hits > seen.current
    seen.current = hits
    if (!fresh || prefersReducedMotion()) return
    if (typeof navigator.vibrate === 'function') navigator.vibrate(BUZZ_MS)
  }, [hits])
}

import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../lib/motion'

/** The `rise` entrance from global.css, timed by the `--dur-enter` and `--ease` tokens. */
const RISE: Keyframe[] = [
  { opacity: 0, transform: 'translateY(8px)' },
  { opacity: 1, transform: 'none' },
]

function enterTiming(el: Element): KeyframeAnimationOptions {
  const style = getComputedStyle(el)
  const ms = Number.parseFloat(style.getPropertyValue('--dur-enter'))
  const easing = style.getPropertyValue('--ease').trim()
  return { duration: Number.isFinite(ms) ? ms : 0, ...(easing ? { easing } : {}) }
}

/**
 * Plays the shared entrance on the element whenever `key` changes (a new question), without remounting it,
 * so focus, drafts and queries on the live DOM are untouched. Does nothing under reduced motion.
 */
export function useEnter<T extends HTMLElement>(key: string | undefined) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || key === undefined || prefersReducedMotion() || typeof el.animate !== 'function')
      return
    const a = el.animate(RISE, enterTiming(el))
    return () => a.cancel()
  }, [key])
  return ref
}

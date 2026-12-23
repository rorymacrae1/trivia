import { useLayoutEffect } from 'react'

/**
 * Pins the page where it is while `locked`. A modal dialog doesn't stop the page behind it scrolling, and on iOS
 * Safari that leaves its buttons drawn in one place and tappable in another until the player scrolls back.
 * `position: fixed` rather than `overflow: hidden`, which iOS ignores for touch.
 *
 * A layout effect, so a dialog closed by navigating away restores before the next page sets its own scroll.
 */
export function useScrollLock(locked: boolean) {
  useLayoutEffect(() => {
    if (!locked) return
    const y = window.scrollY
    const { style } = document.body
    style.position = 'fixed'
    style.top = `-${y}px`
    style.width = '100%'
    return () => {
      style.position = ''
      style.top = ''
      style.width = ''
      if (y !== 0) window.scrollTo(0, y)
    }
  }, [locked])
}

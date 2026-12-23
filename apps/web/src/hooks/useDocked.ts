import { useLayoutEffect, useState, type RefObject } from 'react'

/** How far (px) the page must carry the sticky element past its anchor before it docks, and undocks again.
 * The gap between the two stops flicker when a thumb rests on the line. */
const DOCK_PX = 24
const UNDOCK_PX = 14

/**
 * True while a `position: sticky` element is held at the top of the screen, away from its own place in the page.
 * `anchor` is something beside that place that scrolls with the page. Both tops must line up when at rest. Always false when the
 * element isn't sticky, such as in the desktop layout.
 *
 * Also writes `--keyboard-shift` on the sticky element. An on-screen keyboard doesn't shrink the page: the browser
 * slides the visible part down it, so `top: 0` can be above what the player sees. Adding the shift to `top` keeps
 * the element in view while they type.
 */
export function useDocked(
  sticky: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
): boolean {
  const [docked, setDocked] = useState(false)

  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const measure = () => {
      const el = sticky.current
      const home = anchor.current
      if (!el || !home) return
      // Pinch-zoom also moves the visible part, but there the player is choosing what to look at.
      const zoomed = viewport ? viewport.scale > 1.01 : false
      const shift = viewport && !zoomed ? Math.max(0, viewport.offsetTop) : 0
      el.style.setProperty('--keyboard-shift', `${shift}px`)
      // Worked out from where it should stick, because browsers move a sticky element only at the next frame.
      const style = getComputedStyle(el)
      const line = style.position === 'sticky' ? Number.parseFloat(style.top) : Number.NaN
      const carried = Number.isFinite(line) ? line - home.getBoundingClientRect().top : 0
      setDocked((was) => carried > (was ? UNDOCK_PX : DOCK_PX))
    }
    measure()
    window.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)
    viewport?.addEventListener('scroll', measure)
    viewport?.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
      viewport?.removeEventListener('scroll', measure)
      viewport?.removeEventListener('resize', measure)
    }
  }, [sticky, anchor])

  return docked
}

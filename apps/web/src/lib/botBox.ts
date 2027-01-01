/** Whether Cloudflare is showing a box to tick (ADR-0024 §2), so the screen behind it can say so and make room. */
const listeners = new Set<() => void>()
let shown = false

export const botBox = {
  shown: () => shown,
  show(now: boolean) {
    if (now === shown) return
    shown = now
    for (const l of [...listeners]) l()
  },
  subscribe(onChange: () => void) {
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  },
}

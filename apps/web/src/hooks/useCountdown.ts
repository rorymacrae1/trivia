import { useEffect, useState } from 'react'
import { useApp } from './useApp'

/** Milliseconds left, always derived from `endsAt`. Null when there is no deadline. */
export function useCountdown(endsAt: number | null): number | null {
  const { clock } = useApp()
  const [tick, setTick] = useState({ endsAt, now: clock.now() })
  // A stored tick from before a pause is stale; read the clock until the next tick lands.
  const now = tick.endsAt === endsAt ? tick.now : clock.now()
  useEffect(() => {
    if (endsAt === null) return
    const update = () => setTick({ endsAt, now: clock.now() })
    update()
    const id = window.setInterval(update, 250)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', update)
    }
  }, [endsAt, clock])
  return endsAt === null ? null : Math.max(0, endsAt - now)
}

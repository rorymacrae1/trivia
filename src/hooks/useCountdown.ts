import { useEffect, useState } from 'react'
import { useApp } from './useApp'

/** Milliseconds left, always derived from `endsAt`. Null when there is no deadline. */
export function useCountdown(endsAt: number | null): number | null {
  const { clock } = useApp()
  const [now, setNow] = useState(() => clock.now())
  useEffect(() => {
    if (endsAt === null) return
    const tick = () => setNow(clock.now())
    const id = window.setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [endsAt, clock])
  return endsAt === null ? null : Math.max(0, endsAt - now)
}

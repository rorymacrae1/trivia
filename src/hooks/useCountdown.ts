import { useEffect, useState } from 'react'

/** Remaining ms, derived from `endsAt`. Pass `frozenMs` to pin the clock (previews, screenshots). */
export function useCountdown(endsAt: number, frozenMs?: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (frozenMs !== undefined) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [frozenMs])
  return frozenMs ?? Math.max(0, endsAt - now)
}

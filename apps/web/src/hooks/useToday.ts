import { useEffect, useState } from 'react'
import { dailyKeyFromInstant, nextDailyResetAt } from '@t10/domain'
import { useApp } from './useApp'

/** Current Daily key (Europe/London date). Updates at the London reset and when the tab becomes visible again. */
export function useToday(): string {
  const { clock } = useApp()
  const [today, setToday] = useState(() => dailyKeyFromInstant(clock.now()))
  useEffect(() => {
    let timer = 0
    const check = () => {
      const now = clock.now()
      setToday(dailyKeyFromInstant(now))
      window.clearTimeout(timer)
      timer = window.setTimeout(check, Math.max(0, nextDailyResetAt(now) - now))
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [clock])
  return today
}

/** Increments when another tab writes to storage, so views can reload. */
export function useStorageTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const onStorage = () => setTick((t) => t + 1)
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  return tick
}

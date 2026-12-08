import { useEffect, useState } from 'react'
import { dateKeyFromInstant } from '../domain'
import { useApp } from './useApp'

/** Current local date key. Updates at midnight and when the tab becomes visible again. */
export function useToday(): string {
  const { clock } = useApp()
  const [today, setToday] = useState(() => dateKeyFromInstant(clock.now()))
  useEffect(() => {
    const check = () => setToday(dateKeyFromInstant(clock.now()))
    const id = window.setInterval(check, 1000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', check)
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

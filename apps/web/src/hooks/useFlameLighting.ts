import { useEffect, useState } from 'react'
import type { ProgressRepository } from '../data/repositories/types'

/**
 * Whether to play the streak flame catching light: the first time a finished Daily's day is shown, once a day.
 * `day` is null while there is nothing to light. `undefined` until that is known.
 */
export function useFlameLighting(progress: ProgressRepository, day: string | null) {
  const [state, setState] = useState<{ day: string; catching: boolean }>()
  useEffect(() => {
    if (day === null) return
    let live = true
    void progress.getFlameLitOn().then((last) => {
      if (!live) return
      setState({ day, catching: last !== day })
      if (last !== day) void progress.saveFlameLitOn(day)
    })
    return () => {
      live = false
    }
  }, [progress, day])
  return state?.day === day ? state?.catching : undefined
}

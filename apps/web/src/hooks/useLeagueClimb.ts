import { useEffect, useState } from 'react'
import type { LeaguePlace, ProgressRepository } from '../data/repositories/types'

/** The better place is a climb only within the same league week, for the same player. */
export function climbedFrom(last: LeaguePlace | null, now: LeaguePlace): number | null {
  if (!last || last.week !== now.week || last.tier !== now.tier || last.username !== now.username)
    return null
  return last.rank > now.rank ? last.rank : null
}

/** The place the player has climbed from since they last looked at the board, else null. Remembers this look. */
export function useLeagueClimb(progress: ProgressRepository, place: LeaguePlace | null) {
  const [from, setFrom] = useState<number | null>(null)
  const { week, tier, username, rank } = place ?? {}
  useEffect(() => {
    if (week === undefined || tier === undefined || username === undefined || rank === undefined)
      return
    const now = { week, tier, username, rank }
    let live = true
    void progress.getLeaguePlace().then((last) => {
      if (!live) return
      const climb = climbedFrom(last, now)
      if (climb !== null) setFrom(climb)
      else if (last && last.rank < rank) setFrom(null)
      void progress.saveLeaguePlace(now)
    })
    return () => {
      live = false
    }
  }, [progress, week, tier, username, rank])
  return from !== null && rank !== undefined && from > rank ? from : null
}

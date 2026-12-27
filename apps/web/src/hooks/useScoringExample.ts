import { useCallback, useEffect, useState } from 'react'
import { useApp } from './useApp'
import { useAsync } from './useAsync'
import { useToday } from './useToday'

/** Players with this many finished rounds know how it works. */
export const EARLY_ROUNDS = 3

/** The opening animation is over everything, and a modal dialog would be drawn on top of it. */
const openingPlays = () => document.querySelector('[data-opening]') !== null

function useOpeningPlays(): boolean {
  const [plays, setPlays] = useState(openingPlays)
  useEffect(() => {
    if (!plays) return
    const watch = new MutationObserver(() => {
      if (!openingPlays()) setPlays(false)
    })
    watch.observe(document.body, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [plays])
  return plays
}

/**
 * Whether to open the scoring example over the Daily page: once per device, to players still in their first few rounds.
 * Never by itself in a test browser, like the opening animation (app/opening.ts).
 */
export function useScoringExample(): { due: boolean; seen: () => void } {
  const { progress, views } = useApp()
  const today = useToday()
  const covered = useOpeningPlays()
  const [closed, setClosed] = useState(false)
  const early = useAsync(async () => {
    if (navigator.webdriver || (await progress.loadSettings()).hasSeenHowTo) return false
    return (await views.stats(today)).stats.rounds < EARLY_ROUNDS
  }, 'scoring-example').data

  const seen = useCallback(() => {
    setClosed(true)
    void progress
      .loadSettings()
      .then((s) => progress.saveSettings({ ...s, hasSeenHowTo: true }))
      // Not saved, so it plays again next time.
      .catch(() => undefined)
  }, [progress])

  return { due: early === true && !covered && !closed, seen }
}

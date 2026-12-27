import { useCallback } from 'react'
import { currentPush, unsubscribePush } from '../lib/push'
import { useApp } from './useApp'

/** This browser's Daily reminder (ADR-0028), for the places that have to end it: signing out and deleting. */
export function useReminder() {
  const { views, progress } = useApp()

  /** Keeps the chosen hour in this browser; null when there is no reminder. */
  const remember = useCallback(
    async (hour: number | null) => {
      const settings = await progress.loadSettings()
      await progress.saveSettings({ ...settings, reminderHour: hour })
    },
    [progress],
  )

  /** Asks the server to stop. Needs the player's session, so it goes before signing out. Never throws. */
  const stopOnServer = useCallback(async () => {
    try {
      const sub = await currentPush()
      if (sub) await views.removeReminder(sub.endpoint)
    } catch {
      // The push service tells the server the browser is gone, once `forget` has run.
    }
  }, [views])

  /** Ends it in this browser, for when the server no longer has it. Never throws. */
  const forget = useCallback(async () => {
    try {
      await remember(null)
      await unsubscribePush()
    } catch {
      // Only a leftover in this browser.
    }
  }, [remember])

  return { remember, stopOnServer, forget }
}

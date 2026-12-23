import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { cuesOn, playCue, setCues, subscribeCues, unlockCues } from '../lib/cues'
import { useApp } from './useApp'

/** The sound and vibration setting: off until the player turns it on, then remembered on this device. */
export function useCues() {
  const { progress } = useApp()
  const on = useSyncExternalStore(subscribeCues, cuesOn)
  // A tap can beat the stored setting to it; the tap wins.
  const chosen = useRef(false)

  useEffect(() => {
    let live = true
    void progress.loadSettings().then((s) => {
      if (live && !chosen.current) setCues(s.cues)
    })
    // A remembered setting still needs a tap or key press before the browser lets it be heard.
    window.addEventListener('pointerup', unlockCues)
    window.addEventListener('keydown', unlockCues)
    return () => {
      live = false
      window.removeEventListener('pointerup', unlockCues)
      window.removeEventListener('keydown', unlockCues)
    }
  }, [progress])

  const toggle = useCallback(() => {
    const next = !cuesOn()
    chosen.current = true
    setCues(next)
    unlockCues()
    // A sample, so turning it on shows what it does (and that the phone isn't muted).
    if (next) window.setTimeout(() => playCue({ type: 'hit', best: false }), 60)
    void progress.loadSettings().then((s) => progress.saveSettings({ ...s, cues: next }))
  }, [progress])

  return { on, toggle }
}

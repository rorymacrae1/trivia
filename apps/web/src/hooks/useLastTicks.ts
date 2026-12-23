import { useEffect } from 'react'
import { playCue } from '../lib/cues'

const FROM = 10

/** A tick for each of the last ten seconds. `remainingMs` is null while there is no clock running. */
export function useLastTicks(remainingMs: number | null) {
  const secs = remainingMs === null ? null : Math.ceil(remainingMs / 1000)
  useEffect(() => {
    if (secs !== null && secs > 0 && secs <= FROM) playCue({ type: 'tick' })
  }, [secs])
}

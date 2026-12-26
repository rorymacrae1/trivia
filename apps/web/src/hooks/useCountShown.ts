import { useEffect } from 'react'
import { countOnce } from '../lib/usage'

/** Counts an offer the first time it is on the page (ADR-0034). */
export function useCountShown(event: 'reminder' | 'install' | 'sign_in', shown: boolean) {
  useEffect(() => {
    if (shown) countOnce({ event, detail: 'offered' })
  }, [event, shown])
}

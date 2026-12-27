import { useEffect } from 'react'
import { countVisit, visitUncounted } from '../lib/usage'
import { useApp } from './useApp'

/** Counts a visit that opens on a round. Elsewhere, loading the account counts it (`useAccountState`). */
export function useCountVisit(): void {
  const { views } = useApp()
  useEffect(() => {
    if (!visitUncounted()) return
    views.account().then(
      (a) => countVisit(a.kind !== 'none'),
      () => {},
    )
  }, [views])
}

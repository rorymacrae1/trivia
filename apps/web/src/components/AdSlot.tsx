import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { EARLY_ROUNDS } from '../hooks/useScoringExample'
import { useToday } from '../hooks/useToday'
import { ads, adUnit } from '../lib/ads'
import styles from './AdSlot.module.css'

/**
 * A place for one advert, after everything else on a page (ADR-0039). Never on a `FocusShell` screen or between Daily
 * levels. Nothing while adverts are switched off, in a player's first rounds, or until they agree to ad cookies.
 */
export function AdSlot() {
  const { views } = useApp()
  const today = useToday()
  const unit = adUnit()
  const due = useAsync(
    async () => unit !== null && (await views.stats(today)).stats.rounds >= EARLY_ROUNDS,
    'ad-slot',
  ).data
  const allowed = useSyncExternalStore(ads.subscribe, ads.allowed)
  useEffect(() => {
    if (due) ads.prepare()
  }, [due])
  return unit && due && allowed ? <Advert {...unit} /> : null
}

function Advert({ client, slot }: { client: string; slot: string }) {
  const filled = useRef(false)
  useEffect(() => {
    // Google counts a second request for the same place as an error.
    if (filled.current) return
    filled.current = true
    ads.fill()
  }, [])
  return (
    <aside className={styles.slot} aria-label="Advertisement">
      <p className={styles.label}>Advertisement</p>
      <ins className={`adsbygoogle ${styles.unit}`} data-ad-client={client} data-ad-slot={slot} />
    </aside>
  )
}

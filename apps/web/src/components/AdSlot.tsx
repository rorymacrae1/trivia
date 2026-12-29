import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useAdChoice } from '../hooks/useAdChoice'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { EARLY_ROUNDS } from '../hooks/useScoringExample'
import { useToday } from '../hooks/useToday'
import { adChoice, adUnit, fillAd } from '../lib/ads'
import { Button } from './Button'
import { Card } from './Card'
import styles from './AdSlot.module.css'

/**
 * A place for one advert, after everything else on a page (ADR-0039). Never on a `FocusShell` screen or between Daily
 * levels. Nothing while adverts are switched off or in a player's first rounds. Then it asks once, and shows an advert
 * only after a yes.
 */
export function AdSlot() {
  const { views } = useApp()
  const today = useToday()
  const unit = adUnit()
  const due = useAsync(
    async () => unit !== null && (await views.stats(today)).stats.rounds >= EARLY_ROUNDS,
    'ad-slot',
  ).data
  const choice = useAdChoice()
  if (!unit || !due || choice === 'no') return null
  return choice === 'yes' ? <Advert {...unit} /> : <Ask />
}

/** Both answers look the same, so neither is pushed. */
function Ask() {
  return (
    <Card as="section" className={styles.ask} aria-labelledby="ads-title">
      <h2 id="ads-title" className={styles.title}>
        Can we show you adverts?
      </h2>
      <p className={styles.body}>
        They help pay for Tengle. Google supplies them, and uses cookies to count them and stop
        cheating. They aren't chosen using what you do online. If you say no, the game stays the
        same.
      </p>
      <p className={styles.body}>
        <strong>Under 13?</strong> Ask a parent or guardian to choose. You can change this in
        Settings. <Link to="/privacy">Read more</Link>
      </p>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => adChoice.set('no')}>
          No adverts
        </Button>
        <Button variant="secondary" onClick={() => adChoice.set('yes')}>
          Show adverts
        </Button>
      </div>
    </Card>
  )
}

function Advert({ client, slot }: { client: string; slot: string }) {
  const filled = useRef(false)
  useEffect(() => {
    // Google counts a second request for the same place as an error.
    if (filled.current) return
    filled.current = true
    fillAd(client)
  }, [client])
  return (
    <aside className={styles.slot} aria-label="Advertisement">
      <p className={styles.label}>Advertisement</p>
      <ins
        className={`adsbygoogle ${styles.unit}`}
        data-ad-client={client}
        data-ad-slot={slot}
        // 1 is Google's setting for a child: no personalised adverts, remarketing or other companies' trackers.
        data-tag-for-age-treatment="1"
      />
    </aside>
  )
}

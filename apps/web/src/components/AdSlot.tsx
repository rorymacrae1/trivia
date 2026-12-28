import { useAccount } from '../hooks/useAccount'
import styles from './AdSlot.module.css'

/**
 * A place for one advert, after the game content of a page (ADR-0033). Nothing unless the server switches it on, and
 * then only a sample drawn by the app: no ad network is connected. The switch comes from the shell's account state,
 * which the round screens don't have, so a slot can't show during a round.
 */
export function AdSlot() {
  const { features } = useAccount()
  if (!features?.testAds) return null
  return (
    <aside className={styles.slot} aria-label="Advertisement">
      <p className={styles.label}>Advertisement</p>
      <div className={styles.box}>Sample advert</div>
    </aside>
  )
}

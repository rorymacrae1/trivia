import { NavLink } from 'react-router'
import { useAccount } from '../hooks/useAccount'
import styles from './LeagueTabs.module.css'

/** Between the main league and the private ones (ADR-0040). Nothing where leagues are off. */
export function LeagueTabs() {
  if (!useAccount().features?.leagues) return null
  return (
    <nav className={styles.tabs} aria-label="Leagues">
      <NavLink to="/league" end className={styles.tab}>
        Main league
      </NavLink>
      <NavLink to="/league/private" className={styles.tab}>
        Private leagues
      </NavLink>
    </nav>
  )
}

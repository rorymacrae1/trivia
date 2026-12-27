import { Link, Outlet, useMatch } from 'react-router'
import { cx } from '../components/cx'
import { Icon } from '../components/Icon'
import { OfflineNotice } from '../components/OfflineNotice'
import { SoundSwitch } from '../components/SoundSwitch'
import { useCountVisit } from '../hooks/useCountVisit'
import styles from './FocusShell.module.css'

/** Chrome-free layout for the intro and live round: no nav while the clock runs. */
export function FocusShell() {
  const isIntro = useMatch('/play/:roundId/intro')
  useCountVisit()

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link to="/" className={styles.exit}>
          {isIntro ? <Icon name="back" size={20} /> : null}
          {isIntro ? 'Back' : 'Close'}
        </Link>
        <span className={cx(styles.brand, isIntro && styles.introBrand)} aria-hidden="true">
          Tengle
        </span>
        <SoundSwitch labelled={!!isIntro} />
      </header>
      <main id="main" className={styles.main}>
        {/* During a round Gameplay says so itself, only when an answer is held up. */}
        {isIntro ? <OfflineNotice className={styles.notice} /> : null}
        <Outlet />
      </main>
    </div>
  )
}

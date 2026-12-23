import { Link, Outlet, useMatch } from 'react-router'
import { Icon } from '../components/Icon'
import { OfflineNotice } from '../components/OfflineNotice'
import styles from './FocusShell.module.css'

/** Chrome-free layout for the intro and live round: no nav while the clock runs. */
export function FocusShell() {
  const isIntro = useMatch('/play/:roundId/intro')

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link to="/" className={styles.exit}>
          {isIntro ? <Icon name="back" size={20} /> : null}
          {isIntro ? 'Back' : 'Close'}
        </Link>
        <span className={styles.brand} aria-hidden="true">
          Top 10 Trivia
        </span>
      </header>
      <main id="main" className={styles.main}>
        {/* During a round Gameplay says so itself, only when an answer is held up. */}
        {isIntro ? <OfflineNotice className={styles.notice} /> : null}
        <Outlet />
      </main>
    </div>
  )
}

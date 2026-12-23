import { useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { AccountMenu } from '../components/AccountMenu'
import { Icon, type IconName } from '../components/Icon'
import { Logo } from '../components/Logo'
import { OfflineNotice } from '../components/OfflineNotice'
import { SignInNotice } from '../components/SignInNotice'
import { cx } from '../components/cx'
import { UpdateNotice } from '../components/UpdateNotice'
import { DATA_SOURCE } from '../data/source'
import { AccountContext, useAccountState } from '../hooks/useAccount'
import styles from './AppShell.module.css'

interface NavItem {
  to: string
  label: string
  icon: IconName
  end?: boolean
  /** A page inside this section: the item is marked there too. */
  also?: string
}

const items: NavItem[] = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/daily', label: 'Daily', icon: 'calendar' },
  { to: '/play-more', label: 'Play more', icon: 'loop', also: '/unlimited' },
  { to: '/stats', label: 'Stats', icon: 'chart' },
]
/** Shown when the server has leagues switched on (ADR-0019). */
const league: NavItem = { to: '/league', label: 'League', icon: 'trophy' }

export function AppShell() {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  const account = useAccountState()
  // Until the server answers, an API build keeps League's place so the bar doesn't shift when it appears.
  const leagues = account.features ? account.features.leagues : DATA_SOURCE === 'api' ? null : false

  // Move focus to the page on navigation so keyboard and screen reader users start at the top.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    main.current?.focus({ preventScroll: true })
  }, [pathname])

  return (
    <AccountContext.Provider value={account}>
      <div className={styles.shell}>
        <a className={styles.skip} href="#main">
          Skip to content
        </a>
        <header className={styles.header}>
          <Logo />
          <div className={styles.end}>
            <NavLink to="/how-to-play" className={styles.helpMobile}>
              How to play
            </NavLink>
            <AccountMenu />
          </div>
          <nav className={styles.nav} aria-label="Main">
            <ul className={styles.list}>
              {(leagues === false ? items : [...items, league]).map((item) =>
                item === league && leagues === null ? (
                  <li key={item.to} className={styles.reserved} aria-hidden="true">
                    <span className={styles.link}>
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                    </span>
                  </li>
                ) : (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      className={cx(styles.link, pathname === item.also && styles.current)}
                    >
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                    </NavLink>
                  </li>
                ),
              )}
              <li className={styles.helpDesktop}>
                <NavLink to="/how-to-play" className={styles.link}>
                  <span>How to play</span>
                </NavLink>
              </li>
            </ul>
          </nav>
        </header>
        <main id="main" ref={main} tabIndex={-1} className={styles.main}>
          <OfflineNotice className={styles.notice} />
          <UpdateNotice className={styles.notice} />
          <SignInNotice className={styles.notice} />
          <Outlet />
        </main>
        <footer className={styles.footer}>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
        </footer>
      </div>
    </AccountContext.Provider>
  )
}

import { useEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { Icon, type IconName } from '../components/Icon'
import { Logo } from '../components/Logo'
import styles from './AppShell.module.css'

const items: Array<{ to: string; label: string; icon: IconName; end?: boolean }> = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/daily', label: 'Daily', icon: 'calendar' },
  { to: '/unlimited', label: 'Unlimited', icon: 'loop' },
  { to: '/stats', label: 'Stats', icon: 'chart' },
]

export function AppShell() {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)

  // Move focus to the page on navigation so keyboard and screen reader users start at the top.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    main.current?.focus({ preventScroll: true })
  }, [pathname])

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">
        Skip to content
      </a>
      <header className={styles.header}>
        <Logo />
        <NavLink to="/how-to-play" className={styles.helpMobile}>
          How to play
        </NavLink>
        <nav className={styles.nav} aria-label="Main">
          <ul className={styles.list}>
            {items.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} className={styles.link}>
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              </li>
            ))}
            <li className={styles.helpDesktop}>
              <NavLink to="/how-to-play" className={styles.link}>
                <span>How to play</span>
              </NavLink>
            </li>
          </ul>
        </nav>
      </header>
      <main id="main" ref={main} tabIndex={-1} className={styles.main}>
        <Outlet />
      </main>
    </div>
  )
}

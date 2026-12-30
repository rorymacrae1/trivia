import { useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import type { SignInReturnTo } from '@t10/contracts'
import { useAccount } from '../hooks/useAccount'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { Icon } from './Icon'
import { SignInOptions } from './SignInOptions'
import styles from './AccountMenu.module.css'

/** The listed page nearest to where the player is, to come back to after signing in. */
export function returnToFor(pathname: string): SignInReturnTo {
  if (pathname.startsWith('/stats')) return 'stats'
  if (pathname.startsWith('/league')) return 'league'
  if (pathname.startsWith('/daily')) return 'daily'
  if (pathname.startsWith('/settings')) return 'settings'
  if (pathname.startsWith('/beat')) return 'challenge'
  return 'home'
}

/** Stable, so React calls it once, when the dialog opens. */
const focusOnMount = (el: HTMLElement | null) => el?.focus()

/**
 * The header's way into Settings: the player's name once signed in, else "Sign in" (when the server has it, ADR-0019)
 * and a settings icon, so guests can get there too.
 */
export function AccountMenu() {
  const { account, features } = useAccount()
  const [open, setOpen] = useState(false)
  if (account?.kind === 'registered' && account.name !== null) {
    return (
      <Link to="/settings" className={styles.chip} aria-label={`Settings for ${account.name}`}>
        <span className={styles.avatar} aria-hidden="true">
          {account.name.charAt(0).toUpperCase()}
        </span>
        <span className={styles.name} aria-hidden="true">
          {account.name}
        </span>
      </Link>
    )
  }
  return (
    <>
      {features?.signIn.length && account ? (
        <>
          <button
            type="button"
            className={styles.signIn}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            Sign in
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} titleId="account-title">
            {open ? <Guest leagues={features.leagues} onDone={() => setOpen(false)} /> : null}
          </Dialog>
        </>
      ) : null}
      <NavLink to="/settings" className={styles.settings} aria-label="Settings">
        <Icon name="settings" size={24} />
      </NavLink>
    </>
  )
}

function Guest({ leagues, onDone }: { leagues: boolean; onDone: () => void }) {
  const { pathname } = useLocation()
  return (
    <div className={styles.sheet}>
      <h2 id="account-title" className={styles.title} tabIndex={-1} ref={focusOnMount}>
        Save your progress
      </h2>
      <p className={styles.body}>
        Sign in to keep your rounds and streak, and play on any device.
        {leagues ? ' Signed-in players also compete in monthly leagues.' : ''}
      </p>
      <p className={styles.body}>
        Played before on another device? Sign in the same way as you did there to carry on.
      </p>
      <SignInOptions returnTo={returnToFor(pathname)} />
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onDone}>
          Not now
        </Button>
      </div>
    </div>
  )
}

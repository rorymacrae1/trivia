import { useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import type { SignInMethod, SignInReturnTo } from '@t10/contracts'
import { useAccount } from '../hooks/useAccount'
import { useApp } from '../hooks/useApp'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { SignInOptions } from './SignInOptions'
import { METHOD_LABEL } from './signInMethods'
import { UsernameField, checkUsername, usernameMessage } from './UsernameField'
import styles from './AccountMenu.module.css'

/** The listed page nearest to where the player is, to come back to after signing in. */
export function returnToFor(pathname: string): SignInReturnTo {
  if (pathname.startsWith('/stats')) return 'stats'
  if (pathname.startsWith('/league')) return 'league'
  if (pathname.startsWith('/daily')) return 'daily'
  return 'home'
}

/** Stable, so React calls it once per heading: on open, and when the dialog switches view. */
const focusOnMount = (el: HTMLElement | null) => el?.focus()

/** Where a signed-out browser lands; the notice there says what happened. */
export const SIGNED_OUT_URL = '/?account=signed-out'

/**
 * The header's account entry (ADR-0019, amendment 2026-12-22): "Sign in" for guests, the player's name once
 * signed in. Nothing when the server has no sign-in.
 */
export function AccountMenu() {
  const { account, features } = useAccount()
  const [open, setOpen] = useState(false)
  if (!features?.signIn.length || !account) return null
  const registered = account.kind === 'registered' && account.name !== null
  return (
    <>
      {registered ? (
        <button
          type="button"
          className={styles.chip}
          aria-haspopup="dialog"
          aria-label={`Account: ${account.name}`}
          onClick={() => setOpen(true)}
        >
          <span className={styles.avatar} aria-hidden="true">
            {account.name?.charAt(0).toUpperCase()}
          </span>
          <span className={styles.name} aria-hidden="true">
            {account.name}
          </span>
        </button>
      ) : (
        <button
          type="button"
          className={styles.signIn}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          Sign in
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} titleId="account-title">
        {open ? (
          registered ? (
            <Signed
              name={account.name ?? ''}
              logins={account.logins}
              onDone={() => setOpen(false)}
            />
          ) : (
            <Guest leagues={features.leagues} onDone={() => setOpen(false)} />
          )
        ) : null}
      </Dialog>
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
        {leagues ? ' Signed-in players also compete in weekly leagues.' : ''}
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

/** What the player can sign in with, and the ways they could add (ADR-0022 §4). */
function Logins({ logins }: { logins: readonly SignInMethod[] }) {
  const { features } = useAccount()
  const { pathname } = useLocation()
  const more = features?.signIn.some((m) => !logins.includes(m)) ?? false
  const names = logins.map((m) => METHOD_LABEL[m])
  return (
    <section className={styles.form} aria-labelledby="account-logins">
      <h3 id="account-logins" className={styles.subtitle}>
        Ways to sign in
      </h3>
      {names.length > 0 ? (
        <p className={styles.body}>
          You sign in with {new Intl.ListFormat('en-GB').format(names)}. Do the same on another
          device to carry on there.
        </p>
      ) : null}
      {more ? (
        <>
          <p className={styles.body}>Add another way, so you can always get back in.</p>
          <SignInOptions returnTo={returnToFor(pathname)} link except={logins} />
        </>
      ) : null}
    </section>
  )
}

function Signed({
  name,
  logins,
  onDone,
}: {
  name: string
  logins: readonly SignInMethod[]
  onDone: () => void
}) {
  const { views, progress } = useApp()
  const { setName } = useAccount()
  const [value, setValue] = useState(name)
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'confirm' | 'signing-out'>(
    'idle',
  )
  const [signOutFailed, setSignOutFailed] = useState(false)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const problem = checkUsername(value)
    if (problem) return setError(problem)
    setState('saving')
    setError(null)
    try {
      const result = await views.updateUsername(value)
      if (result.ok) {
        setName(result.name)
        setValue(result.name)
        setState('saved')
      } else {
        setError(usernameMessage(result.reason))
        setState('idle')
      }
    } catch {
      setError(usernameMessage('failed'))
      setState('idle')
    }
  }

  const signOut = async () => {
    setState('signing-out')
    try {
      await views.signOut()
      await progress.clearLeaguePlace()
      // A fresh load, so nothing of the signed-in player is left on screen.
      window.location.assign(SIGNED_OUT_URL)
    } catch {
      setSignOutFailed(true)
      setState('confirm')
    }
  }

  if (state === 'confirm' || state === 'signing-out') {
    return (
      // A key, so the heading is a new element and takes focus from the button that just went away.
      <div key="confirm" className={styles.sheet}>
        <h2 id="account-title" className={styles.title} tabIndex={-1} ref={focusOnMount}>
          Sign out?
        </h2>
        <p className={styles.body}>
          Your rounds and streak stay with your account. On this device you'll play as a new guest
          until you sign in again.
        </p>
        {signOutFailed ? <p role="alert">Couldn't sign out just now. Try again.</p> : null}
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setState('idle')}>
            Cancel
          </Button>
          <Button variant="danger" onClick={signOut} disabled={state === 'signing-out'}>
            Sign out
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.sheet}>
      <h2 id="account-title" className={styles.title} tabIndex={-1} ref={focusOnMount}>
        Your account
      </h2>
      <form className={styles.form} onSubmit={save} noValidate>
        <UsernameField
          id="account-name"
          label="Your name"
          value={value}
          onChange={(v) => {
            setValue(v)
            setError(null)
            if (state === 'saved') setState('idle')
          }}
          error={error}
          disabled={state === 'saving'}
        />
        <div className={styles.row}>
          <Button type="submit" variant="secondary" disabled={state === 'saving' || value === name}>
            Save name
          </Button>
          {state === 'saved' ? (
            <p role="status" className={styles.saved}>
              Saved.
            </p>
          ) : null}
        </div>
      </form>
      <Logins logins={logins} />
      <div className={styles.actions}>
        <Button variant="ghost" onClick={() => setState('confirm')}>
          Sign out
        </Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  )
}

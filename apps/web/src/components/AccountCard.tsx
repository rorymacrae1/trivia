import type { AccountView } from '../data/views/types'
import { useApp } from '../hooks/useApp'
import { Button } from './Button'
import { Card } from './Card'
import { cx } from './cx'
import { SignInButton } from './SignInButton'
import styles from './AccountCard.module.css'

interface Props {
  account: AccountView
  className?: string | undefined
}

/** Sign in to keep progress, or see who is signed in and sign out (ADR-0019). */
export function AccountCard({ account, className }: Props) {
  const { views } = useApp()
  const signOut = async () => {
    await views.signOut()
    // A fresh load, so nothing of the signed-in player is left on screen.
    window.location.assign('/')
  }
  const registered = account.kind === 'registered'
  return (
    <Card as="section" className={cx(styles.card, className)} aria-labelledby="account-title">
      <h2 id="account-title" className={styles.title}>
        {registered ? `Signed in as ${account.name}` : 'Keep your progress'}
      </h2>
      <p className={styles.body}>
        {registered
          ? 'Sign in with the same Google account on another device to carry on there.'
          : 'Sign in to save your rounds and streak and play on any device. If you already have an account, rounds played here as a guest stay separate.'}
      </p>
      <div className={styles.actions}>
        {registered ? (
          <Button variant="secondary" onClick={signOut}>
            Sign out
          </Button>
        ) : (
          <SignInButton returnTo="stats" />
        )}
      </div>
    </Card>
  )
}

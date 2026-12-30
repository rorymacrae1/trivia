import type { SignInReturnTo } from '@t10/contracts'
import { useAccount } from '../hooks/useAccount'
import { useCountShown } from '../hooks/useCountShown'
import { Card } from './Card'
import { cx } from './cx'
import { SignInOptions } from './SignInOptions'
import styles from './SaveProgressCard.module.css'

interface Props {
  returnTo: SignInReturnTo
  className?: string | undefined
  /** Said instead of the usual title and reason. */
  title?: string
  body?: string
}

/** Asks a guest to sign in, when there is something to keep (ADR-0019, amendment 2026-12-22). Else nothing. */
export function SaveProgressCard({ returnTo, className, title, body }: Props) {
  const { account, features } = useAccount()
  const shown = !!features?.signIn.length && account !== null && account.kind !== 'registered'
  useCountShown('sign_in', shown)
  if (!shown) return null
  const streak = account.streak >= 2 ? `Save your ${account.streak}-day streak` : null
  return (
    <Card as="section" className={cx(styles.card, className)} aria-labelledby="save-title">
      <h2 id="save-title" className={styles.title}>
        {title ?? streak ?? 'Save your progress'}
      </h2>
      <p className={styles.body}>
        {body ??
          `Sign in to keep your rounds and streak, and play on any device.${
            features.leagues ? ' Signed-in players also compete in monthly leagues.' : ''
          }`}
      </p>
      <div className={styles.actions}>
        <SignInOptions returnTo={returnTo} />
      </div>
    </Card>
  )
}

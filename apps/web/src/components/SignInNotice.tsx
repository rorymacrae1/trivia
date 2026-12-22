import { useSearchParams } from 'react-router'
import { SignInResult } from '@t10/contracts'
import styles from './SignInNotice.module.css'

const TEXT: Record<SignInResult, string> = {
  linked: "You're signed in. Your rounds and streak are saved to your account.",
  existing:
    "You're signed in to your existing account. Rounds played here as a guest weren't added to it.",
  cancelled: 'Sign-in was cancelled. Nothing has changed.',
  busy: 'Lots of people are signing in from your network right now. Try again in a little while.',
  failed: "Sign-in didn't work. Try again.",
}

/** How the last sign-in went, from `?signin=` on the page it returned to. */
export function SignInNotice() {
  const [params] = useSearchParams()
  const result = SignInResult.safeParse(params.get('signin'))
  if (!result.success) return null
  return (
    <p className={styles.notice} role="status">
      {TEXT[result.data]}
    </p>
  )
}

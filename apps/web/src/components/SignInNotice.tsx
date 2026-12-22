import { useSearchParams } from 'react-router'
import { SignInResult } from '@t10/contracts'
import styles from './SignInNotice.module.css'

const TEXT: Record<SignInResult, string> = {
  linked: "You're signed in. Your rounds and streak are saved to your account.",
  existing:
    "You're signed in to your existing account. Rounds played here as a guest weren't added to it.",
  added: 'Added. You can use it to sign in to this account from now on.',
  taken:
    'That sign-in already belongs to another account, so it was not added. Nothing has changed.',
  already:
    'This account already has a sign-in of that kind, so nothing was added. Nothing has changed.',
  cancelled: 'Sign-in was cancelled. Nothing has changed.',
  busy: 'Lots of people are signing in from your network right now. Try again in a little while.',
  failed: "Sign-in didn't work. Try again.",
}

const SIGNED_OUT = "You're signed out. Sign in again to see your rounds and streak."

/**
 * How the last sign-in went (`?signin=`, set by the API's callback) or that the player signed out
 * (`?account=signed-out`). Shown by the shell on whichever page the browser landed on.
 */
export function SignInNotice({ className }: { className?: string }) {
  const [params] = useSearchParams()
  const result = SignInResult.safeParse(params.get('signin'))
  const text = result.success
    ? TEXT[result.data]
    : params.get('account') === 'signed-out'
      ? SIGNED_OUT
      : null
  if (text === null) return null
  return (
    <p className={[styles.notice, className].filter(Boolean).join(' ')} role="status">
      {text}
    </p>
  )
}

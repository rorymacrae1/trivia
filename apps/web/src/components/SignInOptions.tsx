import { useState } from 'react'
import type { SignInMethod, SignInReturnTo } from '@t10/contracts'
import { useAccount } from '../hooks/useAccount'
import { count } from '../lib/usage'
import { Button } from './Button'
import { EmailSignIn } from './EmailSignIn'
import { ProviderMark } from './ProviderMark'
import { SignInButton } from './SignInButton'
import { METHOD_LABEL } from './signInMethods'
import styles from './SignInOptions.module.css'

/** Built, but waiting on an account with the provider or email sender. Shown disabled until the server has its settings (ADR-0022 §5). */
const COMING_LATER: readonly SignInMethod[] = ['apple', 'email']

interface Props {
  returnTo: SignInReturnTo
  /** Adds a login to the signed-in player, instead of signing in with it. */
  link?: boolean
  /** Methods not to offer, because the player already has them. */
  except?: readonly SignInMethod[]
}

/** Every way to sign in that the server has switched on, in the server's order (ADR-0022 §5). */
export function SignInOptions({ returnTo, link = false, except = [] }: Props) {
  const { features } = useAccount()
  const [email, setEmail] = useState(false)
  const offered = features?.signIn ?? []
  // Only beside something that works, and not among the ways to add to an account.
  const later = link || offered.length === 0 ? [] : COMING_LATER.filter((m) => !offered.includes(m))
  const openEmail = () => {
    if (!link) count({ event: 'sign_in', detail: 'email' })
    setEmail(true)
  }
  if (email) {
    return <EmailSignIn returnTo={returnTo} link={link} onBack={() => setEmail(false)} />
  }
  return (
    <div className={styles.options}>
      {offered
        .filter((method) => !except.includes(method))
        .map((method) =>
          method === 'email' ? (
            <Button key={method} variant="light" fullWidth onClick={openEmail}>
              <ProviderMark method="email" />
              {link ? 'Add email' : 'Continue with email'}
            </Button>
          ) : (
            <SignInButton key={method} method={method} returnTo={returnTo} link={link} />
          ),
        )}
      {later.map((method) => (
        <Button key={method} variant="light" fullWidth disabled>
          <ProviderMark method={method} />
          {method === 'email' ? 'Email' : METHOD_LABEL[method]} coming later
        </Button>
      ))}
    </div>
  )
}

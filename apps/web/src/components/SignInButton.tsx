import { useEffect, useState } from 'react'
import type { SignInMethod, SignInReturnTo } from '@t10/contracts'
import { BOT_CHECK_FAILED, isBotCheckFailure } from '../hooks/botCheck'
import { useApp } from '../hooks/useApp'
import { count } from '../lib/usage'
import { Button } from './Button'
import { ProviderMark } from './ProviderMark'
import { METHOD_LABEL } from './signInMethods'

interface Props {
  method: Exclude<SignInMethod, 'email'>
  returnTo: SignInReturnTo
  /** Adds this login to the signed-in player, instead of signing in with it. */
  link?: boolean
}

/** Leaves for Google or Apple and comes back to `returnTo` with `?signin=` (ADR-0019 §2). */
export function SignInButton({ method, returnTo, link = false }: Props) {
  const { views } = useApp()
  const [state, setState] = useState<'idle' | 'leaving' | 'failed' | 'bot'>('idle')
  // Back from the provider: the browser may restore this page from its cache with the button still disabled.
  useEffect(() => {
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) setState('idle')
    }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])
  const go = async () => {
    if (!link) count({ event: 'sign_in', detail: method })
    setState('leaving')
    try {
      window.location.assign(await views.startSignIn(method, returnTo, link))
    } catch (e) {
      setState(isBotCheckFailure(e) ? 'bot' : 'failed')
    }
  }
  const label = METHOD_LABEL[method]
  return (
    <>
      <Button variant="light" fullWidth onClick={go} disabled={state === 'leaving'}>
        <ProviderMark method={method} />
        {state === 'leaving'
          ? `Opening ${label}…`
          : link
            ? `Add ${label}`
            : `Continue with ${label}`}
      </Button>
      {state === 'failed' ? (
        <p role="alert">Couldn't reach sign-in. Try again in a moment.</p>
      ) : null}
      {state === 'bot' ? <p role="alert">{BOT_CHECK_FAILED}</p> : null}
    </>
  )
}

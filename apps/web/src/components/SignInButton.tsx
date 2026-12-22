import { useState } from 'react'
import type { SignInReturnTo } from '@t10/contracts'
import { useApp } from '../hooks/useApp'
import { Button } from './Button'

/** Leaves for Google and comes back to `returnTo` with `?signin=` (ADR-0019 §2). */
export function SignInButton({ returnTo }: { returnTo: SignInReturnTo }) {
  const { views } = useApp()
  const [state, setState] = useState<'idle' | 'leaving' | 'failed'>('idle')
  const go = async () => {
    setState('leaving')
    try {
      window.location.assign(await views.startSignIn(returnTo))
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <Button onClick={go} disabled={state === 'leaving'}>
        {state === 'leaving' ? 'Opening Google…' : 'Continue with Google'}
      </Button>
      {state === 'failed' ? (
        <p role="alert">Couldn't reach sign-in. Try again in a moment.</p>
      ) : null}
    </>
  )
}

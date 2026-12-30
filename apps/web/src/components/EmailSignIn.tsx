import { useId, useState, type FormEvent } from 'react'
import { EmailCodeRequest, type SignInReturnTo } from '@t10/contracts'
import type { EmailCodeProblem } from '../data/views/types'
import { BOT_CHECK_FAILED } from '../hooks/botCheck'
import { useApp } from '../hooks/useApp'
import { Button } from './Button'
import { cx } from './cx'
import styles from './SignInOptions.module.css'

const MESSAGE: Record<EmailCodeProblem | 'address' | 'digits' | 'failed', string> = {
  address: 'Enter an email address, like name@example.com.',
  digits: 'Enter the 6 digits from the email.',
  wrong: "That code isn't right. Check it and try again.",
  expired: 'That code no longer works. Send a new one.',
  busy: 'Too many tries just now. Wait a while, then try again.',
  bot: BOT_CHECK_FAILED,
  failed: "That didn't work just now. Try again in a moment.",
}

/** Stable, so React calls it once per field: focus follows the player to each step. */
const focusOnMount = (el: HTMLElement | null) => el?.focus()

interface Props {
  returnTo: SignInReturnTo
  link: boolean
  onBack: () => void
}

/** Sign-in by a code sent to an address, without leaving the page (ADR-0022 §3). */
export function EmailSignIn({ returnTo, link, onBack }: Props) {
  const { views } = useApp()
  const id = useId()
  const [step, setStep] = useState<'address' | 'code'>('address')
  const [address, setAddress] = useState('')
  const [code, setCode] = useState('')
  /** What is on its way to the server, so its button can say so. */
  const [pending, setPending] = useState<'send' | 'verify' | null>(null)
  const busy = pending !== null
  const [error, setError] = useState<string | null>(null)
  const [sentAgain, setSentAgain] = useState(false)

  const send = async () => {
    setPending('send')
    setError(null)
    setSentAgain(false)
    try {
      const result = await views.sendEmailCode(address)
      if (!result.ok) return setError(MESSAGE[result.reason])
      setSentAgain(step === 'code')
      setCode('')
      setStep('code')
    } catch {
      setError(MESSAGE.failed)
    } finally {
      setPending(null)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (step === 'address') {
      if (!EmailCodeRequest.safeParse({ email: address }).success) return setError(MESSAGE.address)
      return send()
    }
    if (!/^\d{6}$/.test(code)) return setError(MESSAGE.digits)
    setPending('verify')
    setError(null)
    setSentAgain(false)
    try {
      const result = await views.verifyEmailCode(code, returnTo, link)
      // A fresh load, as after Google. The form stays busy until the page goes.
      if (result.ok) return window.location.assign(result.location)
      setError(MESSAGE[result.reason])
    } catch {
      setError(MESSAGE.failed)
    }
    setPending(null)
  }

  const sendingFirst = step === 'address' && pending === 'send'
  const sendingAgain = step === 'code' && pending === 'send'
  const verifying = pending === 'verify'

  const field = {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': cx(step === 'code' && `${id}-hint`, error && `${id}-error`) || undefined,
  }
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {step === 'address' ? (
        <>
          <label htmlFor={`${id}-email`} className={styles.label}>
            Your email
          </label>
          <input
            key="email"
            id={`${id}-email`}
            ref={focusOnMount}
            className={styles.input}
            type="email"
            autoComplete="email"
            maxLength={254}
            value={address}
            onChange={(e) => {
              setAddress(e.target.value)
              setError(null)
            }}
            {...field}
          />
        </>
      ) : (
        <>
          <p id={`${id}-hint`} className={styles.hint}>
            We sent a 6-digit code to {address.trim()}. It works for 10 minutes. Check your junk
            folder if you can't see it.
          </p>
          <label htmlFor={`${id}-code`} className={styles.label}>
            Code
          </label>
          <input
            key="code"
            id={`${id}-code`}
            ref={focusOnMount}
            className={cx(styles.input, styles.code)}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => {
              // Pasted codes often bring spaces.
              setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
              setError(null)
            }}
            {...field}
          />
        </>
      )}
      {error ? (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {sentAgain ? <p role="status">We sent a new code.</p> : null}
      <Button type="submit" fullWidth disabled={busy} aria-busy={sendingFirst || verifying}>
        {sendingFirst || verifying ? <span className={styles.spinner} aria-hidden="true" /> : null}
        {step === 'address'
          ? sendingFirst
            ? 'Sending…'
            : 'Send me a code'
          : verifying
            ? link
              ? 'Adding email…'
              : 'Signing in…'
            : link
              ? 'Add email'
              : 'Sign in'}
      </Button>
      {step === 'code' ? (
        <Button variant="ghost" onClick={send} disabled={busy} aria-busy={sendingAgain}>
          {sendingAgain ? <span className={styles.spinner} aria-hidden="true" /> : null}
          {sendingAgain ? 'Sending…' : 'Send a new code'}
        </Button>
      ) : null}
      <Button
        variant="ghost"
        disabled={busy}
        onClick={() => {
          if (step === 'address') return onBack()
          setStep('address')
          setError(null)
          setSentAgain(false)
        }}
      >
        {step === 'address' ? 'Back' : 'Use a different email'}
      </Button>
    </form>
  )
}

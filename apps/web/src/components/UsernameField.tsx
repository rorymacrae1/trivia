import { Username } from '@t10/contracts'
import type { UsernameChange } from '../data/views/types'
import styles from './UsernameField.module.css'

type Problem = Extract<UsernameChange, { ok: false }>['reason'] | 'failed'

const MESSAGE: Record<Problem, string> = {
  invalid: 'Use 3 to 20 letters, numbers or underscores.',
  taken: 'Someone already has that name. Try another.',
  'not-allowed': "That name isn't allowed. Try another.",
  failed: "Couldn't save your name just now. Try again.",
}

/** The message for a name the player typed, or null when it may be sent. */
export function checkUsername(value: string): string | null {
  return Username.safeParse(value).success ? null : MESSAGE.invalid
}

export function usernameMessage(problem: Problem): string {
  return MESSAGE[problem]
}

interface Props {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  error: string | null
  disabled?: boolean
}

/** The name other players see (ADR-0009 §1). The server has the last word on taken and blocked names. */
export function UsernameField({ id, label, value, onChange, error, disabled }: Props) {
  const hint = `${id}-hint`
  const err = `${id}-error`
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={20}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${hint} ${err}` : hint}
      />
      <p id={hint} className={styles.hint}>
        Letters, numbers and underscores. Others see this in leagues.
      </p>
      {error ? (
        <p id={err} className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

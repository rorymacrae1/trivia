import type { Ref } from 'react'
import { cx } from './cx'
import styles from './AnswerInput.module.css'

interface Props {
  value: string
  /** `value` is an answer the game filled in, waiting for the player to confirm it (ADR-0033). */
  suggested?: boolean
  onChange: (value: string) => void
  describedBy: string
  inputRef?: Ref<HTMLInputElement>
}

/** Longer than this doesn't fit a phone at full size. */
const LONG = 22

export function AnswerInput({ value, suggested = false, onChange, describedBy, inputRef }: Props) {
  return (
    <input
      ref={inputRef}
      className={cx(
        styles.input,
        value.length > LONG && styles.long,
        suggested && styles.suggested,
      )}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      // A held Enter would confirm a suggestion before the player has read it.
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.repeat) e.preventDefault()
      }}
      aria-label="Your answer"
      aria-describedby={describedBy}
      placeholder="Type an answer"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      enterKeyHint="send"
    />
  )
}

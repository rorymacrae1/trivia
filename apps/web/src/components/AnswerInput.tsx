import type { Ref } from 'react'
import styles from './AnswerInput.module.css'

interface Props {
  value: string
  onChange: (value: string) => void
  describedBy: string
  inputRef?: Ref<HTMLInputElement>
}

export function AnswerInput({ value, onChange, describedBy, inputRef }: Props) {
  return (
    <input
      ref={inputRef}
      className={styles.input}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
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

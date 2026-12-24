import { useEffect, useRef, useState } from 'react'
import { useAccount } from '../hooks/useAccount'
import { useApp } from '../hooks/useApp'
import { prefersInstantReveal } from '../lib/motion'
import { Button } from './Button'
import styles from './NamePicker.module.css'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const STEP_MS = 40
const STEPS = 12

/** The name with the letters after the first `settled` ones mixed up. */
const scramble = (name: string, settled: number) =>
  name.slice(0, settled) +
  Array.from(name.slice(settled), () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join(
    '',
  )

const MESSAGE = {
  busy: "That's a lot of new names. Try again in an hour.",
  failed: "Couldn't get a new name just now. Try again.",
}

/**
 * The made-up name other players see, and a button for another (ADR-0031). The server picks it and it is saved at
 * once; nothing can be typed.
 */
export function NamePicker({ label, name }: { label: string; name: string }) {
  const { views } = useApp()
  const { setName } = useAccount()
  const [picked, setPicked] = useState<string | null>(null)
  const [mixing, setMixing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearInterval(timer.current), [])

  const settle = (next: string) => {
    window.clearInterval(timer.current)
    setMixing(null)
    if (prefersInstantReveal()) return
    let step = 0
    setMixing(scramble(next, 0))
    timer.current = window.setInterval(() => {
      step += 1
      if (step >= STEPS) window.clearInterval(timer.current)
      setMixing(step >= STEPS ? null : scramble(next, Math.floor((next.length * step) / STEPS)))
    }, STEP_MS)
  }

  const shuffle = async () => {
    // Not `disabled`, which would drop keyboard focus between shuffles.
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const result = await views.shuffleName()
      if (result.ok) {
        setPicked(result.name)
        setName(result.name)
        settle(result.name)
      } else {
        setError(MESSAGE[result.reason])
      }
    } catch {
      setError(MESSAGE.failed)
    } finally {
      setSaving(false)
    }
  }

  const shown = picked ?? name
  return (
    <div className={styles.picker}>
      <p className={styles.label}>{label}</p>
      <div className={styles.row}>
        <p className={styles.name}>
          {mixing !== null ? <span aria-hidden="true">{mixing}</span> : null}
          <span role="status" className={mixing !== null ? styles.hidden : undefined}>
            {shown}
          </span>
        </p>
        <Button variant="secondary" onClick={shuffle} aria-disabled={saving}>
          Shuffle name
        </Button>
      </div>
      <p className={styles.hint}>
        Others see this in leagues. Each shuffle saves a new name and you can't go back to the old
        one.
      </p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

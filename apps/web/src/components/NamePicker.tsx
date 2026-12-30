import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { PlayerName, type NameLeague } from '@t10/contracts'
import type { NameChoice } from '../data/views/types'
import { useAccount } from '../hooks/useAccount'
import { useApp } from '../hooks/useApp'
import { prefersInstantReveal } from '../lib/motion'
import { Button } from './Button'
import { cx } from './cx'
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

const MESSAGE: Record<
  Extract<NameChoice, { ok: false }>['reason'] | 'format' | 'shuffle' | 'choose',
  string
> = {
  busy: "That's a lot of new names. Try again in an hour.",
  shuffle: "Couldn't get a new name just now. Try again.",
  choose: "Couldn't save that name just now. Try again.",
  format:
    'Use 3 to 16 letters and numbers, starting with a letter, with 3 numbers at most. No spaces.',
  taken: 'Someone already has that name. Try another.',
  refused: "That name isn't allowed. Try another.",
  'made-up-only':
    'Other players reported several of your names, so you can only use made-up ones for now.',
}

const SEEN_BY: Record<NameLeague, string> = {
  main: 'Everyone in your main league sees this, and you may not know them.',
  private: 'Only players in your private leagues see this.',
}

/** Stable, so React calls it once: focus follows the player into the form. */
const focusOnMount = (el: HTMLElement | null) => el?.focus()

/**
 * The name other players see in the main league, or in private leagues (ADR-0042): a made-up one, with a button for another (ADR-0031), or one the player types (ADR-0041).
 * Either is saved at once. The server checks what is typed.
 */
export function NamePicker({
  label,
  name,
  league,
}: {
  label: string
  name: string
  league: NameLeague
}) {
  const { views } = useApp()
  const { setName } = useAccount()
  const id = useId()
  const [picked, setPicked] = useState<string | null>(null)
  const [mixing, setMixing] = useState<string | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const chooseButton = useRef<HTMLDivElement>(null)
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

  const save = async (
    ask: () => Promise<NameChoice>,
    failed: string,
    done: (n: string) => void,
  ) => {
    // Not `disabled`, which would drop keyboard focus between shuffles.
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const result = await ask()
      if (result.ok) {
        setPicked(result.name)
        setName(result.name, league)
        done(result.name)
      } else {
        setError(MESSAGE[result.reason])
      }
    } catch {
      setError(failed)
    } finally {
      setSaving(false)
    }
  }

  const shuffle = () => save(() => views.shuffleName(league), MESSAGE.shuffle, settle)

  const close = () => {
    setTyped(null)
    setError(null)
    // The form is going and would take the focus with it.
    window.setTimeout(() => chooseButton.current?.querySelector('button')?.focus())
  }

  const choose = (e: FormEvent) => {
    e.preventDefault()
    const wanted = PlayerName.safeParse(typed)
    if (!wanted.success) return setError(MESSAGE.format)
    void save(() => views.chooseName(wanted.data, league), MESSAGE.choose, close)
  }

  const shown = picked ?? name
  const message = error ? (
    <p id={`${id}-error`} className={styles.error} role="alert">
      {error}
    </p>
  ) : null
  return (
    <div className={styles.picker} role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className={styles.label}>
        {label}
      </p>
      <p className={styles.name}>
        {mixing !== null ? <span aria-hidden="true">{mixing}</span> : null}
        <span role="status" className={mixing !== null ? styles.hidden : undefined}>
          {shown}
        </span>
      </p>
      {typed === null ? (
        <>
          <div className={styles.actions} ref={chooseButton}>
            <Button variant="secondary" onClick={() => (setTyped(''), setError(null))}>
              Choose a name
            </Button>
            <Button variant="secondary" onClick={shuffle} aria-disabled={saving}>
              Shuffle name
            </Button>
          </div>
          <p className={styles.hint}>
            {SEEN_BY[league]} Shuffle gives you a made-up name and saves it straight away.
          </p>
          {message}
        </>
      ) : (
        <form className={styles.form} onSubmit={choose} noValidate>
          <label htmlFor={`${id}-name`} className={styles.label}>
            New name
          </label>
          <input
            id={`${id}-name`}
            ref={focusOnMount}
            className={styles.input}
            value={typed}
            maxLength={16}
            autoComplete="off"
            autoCapitalize="words"
            spellCheck={false}
            onChange={(e) => {
              setTyped(e.target.value)
              setError(null)
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={cx(`${id}-hint`, error && `${id}-error`)}
          />
          {message}
          <p id={`${id}-hint`} className={styles.hint}>
            3 to 16 letters and numbers. No spaces. Other players will see it, so keep it friendly.
            Don't use your full name, age, school or anything else that says who you are.
          </p>
          <div className={styles.actions}>
            <Button type="submit" aria-disabled={saving}>
              Save name
            </Button>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}

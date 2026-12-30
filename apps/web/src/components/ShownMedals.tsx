import { useRef, useState } from 'react'
import { SHOWN_MEDALS_MAX } from '@t10/contracts'
import type { MedalId } from '@t10/domain'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { ChoiceChip } from './ChoiceChip'
import { MedalIcon } from './MedalIcon'
import { medalTitle } from './medalNames'
import styles from './ShownMedals.module.css'

/** Which medals private leagues see beside the player's name (ADR-0048 §8). None until they choose. */
export function ShownMedals() {
  const { views } = useApp()
  const view = useAsync(() => views.achievements(), 'shown-medals').data
  const [picked, setPicked] = useState<MedalId[] | null>(null)
  const [failed, setFailed] = useState(false)
  // Saved one at a time, so the last choice is the one kept.
  const saved = useRef<MedalId[] | null>(null)
  const queue = useRef(Promise.resolve())

  const mine = view?.medals.flatMap((m) => (m.tier ? [{ id: m.id, tier: m.tier }] : [])) ?? []
  if (!view?.shownMedals || mine.length === 0) return null
  const before = view.shownMedals
  const shown = picked ?? before
  const toggle = (id: MedalId) => {
    const next = shown.includes(id) ? shown.filter((s) => s !== id) : [...shown, id]
    setPicked(next)
    setFailed(false)
    queue.current = queue.current.then(async () => {
      try {
        await views.showMedals(next)
        saved.current = next
      } catch {
        setPicked(saved.current ?? before)
        setFailed(true)
      }
    })
  }
  return (
    <fieldset className={styles.set}>
      <legend className={styles.legend}>Medals in private leagues</legend>
      <p className={styles.hint}>
        Choose up to three to show beside your name. Only players in your private leagues see them.
      </p>
      <div className={styles.chips}>
        {mine.map(({ id, tier }) => (
          <ChoiceChip
            key={id}
            label={medalTitle(id, tier)}
            icon={<MedalIcon id={id} tier={tier} size={24} />}
            checked={shown.includes(id)}
            disabled={!shown.includes(id) && shown.length >= SHOWN_MEDALS_MAX}
            onChange={() => toggle(id)}
          />
        ))}
      </div>
      {failed ? <p role="alert">Couldn't save that just now. Try again.</p> : null}
    </fieldset>
  )
}

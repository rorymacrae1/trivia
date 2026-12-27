import { useCues } from '../hooks/useCues'
import { cuesLabel } from '../lib/cues'
import { Icon } from './Icon'
import styles from './SoundSwitch.module.css'

/**
 * Turns sound, and vibration where the phone has it, on or off. `labelled` adds the word where there is room and no
 * clock running.
 */
export function SoundSwitch({ labelled = false }: { labelled?: boolean }) {
  const { on, toggle } = useCues()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={cuesLabel()}
      className={styles.switch}
      // Keeps the answer box focused, and the phone keyboard open, mid-round.
      onMouseDown={(e) => e.preventDefault()}
      onClick={toggle}
    >
      {labelled ? <span aria-hidden="true">Sound {on ? 'on' : 'off'}</span> : null}
      <Icon name={on ? 'sound' : 'muted'} size={22} />
    </button>
  )
}

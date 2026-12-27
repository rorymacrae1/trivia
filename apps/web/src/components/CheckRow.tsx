import type { ReactNode } from 'react'
import styles from './CheckRow.module.css'

interface Props {
  checked: boolean
  onChange: (next: boolean) => void
  children: ReactNode
}

/** A setting that is on or off: a tick box and its label, tappable anywhere on the row. */
export function CheckRow({ checked, onChange, children }: Props) {
  return (
    <label className={styles.row}>
      <input
        type="checkbox"
        className={styles.box}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  )
}

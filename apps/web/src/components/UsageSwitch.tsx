import { useState } from 'react'
import { setUsageOn, usageOn } from '../lib/usage'
import styles from './UsageSwitch.module.css'

/** The opt-out from counting visits and taps (ADR-0034), kept in this browser. */
export function UsageSwitch() {
  const [on, setOn] = useState(usageOn)
  const change = (next: boolean) => {
    setUsageOn(next)
    // Read back: a browser that asks sites not to track stays off.
    setOn(usageOn())
  }
  return (
    <label className={styles.row}>
      <input
        type="checkbox"
        className={styles.box}
        checked={on}
        onChange={(e) => change(e.target.checked)}
      />
      Count my visits and what I use
    </label>
  )
}

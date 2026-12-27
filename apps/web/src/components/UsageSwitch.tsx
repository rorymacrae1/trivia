import { useState } from 'react'
import { setUsageOn, usageOn } from '../lib/usage'
import { CheckRow } from './CheckRow'

/** The opt-out from counting visits and taps (ADR-0034), kept in this browser. */
export function UsageSwitch() {
  const [on, setOn] = useState(usageOn)
  const change = (next: boolean) => {
    setUsageOn(next)
    // Read back: a browser that asks sites not to track stays off.
    setOn(usageOn())
  }
  return (
    <CheckRow checked={on} onChange={change}>
      Count my visits and what I use
    </CheckRow>
  )
}

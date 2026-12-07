import { useState } from 'react'
import { useCountdown } from '../hooks/useCountdown'
import { formatHms } from '../lib/format'

function nextMidnight(): number {
  const d = new Date()
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

/** Time until the next local midnight. Mock: real rollover logic is M2c. */
export function NextDaily({ className }: { className?: string }) {
  const [endsAt] = useState(nextMidnight)
  const remaining = useCountdown(endsAt)
  return (
    <p className={className}>
      Next Daily in{' '}
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatHms(remaining)}</span>
    </p>
  )
}

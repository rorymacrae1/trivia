import { useApp } from '../hooks/useApp'
import { useCountdown } from '../hooks/useCountdown'
import { useToday } from '../hooks/useToday'
import { formatHms } from '../lib/format'

function nextMidnight(now: number): number {
  const d = new Date(now)
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

/** Time until the next local midnight, when the Daily rolls over. */
export function NextDaily({ className }: { className?: string }) {
  const { clock } = useApp()
  useToday() // re-renders at midnight so the deadline moves to the next day
  const endsAt = nextMidnight(clock.now())
  const remaining = useCountdown(endsAt)
  return (
    <p className={className}>
      Next Daily in{' '}
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatHms(remaining ?? 0)}</span>
    </p>
  )
}

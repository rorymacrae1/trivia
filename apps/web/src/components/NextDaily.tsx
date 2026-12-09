import { nextDailyResetAt } from '@t10/domain'
import { useApp } from '../hooks/useApp'
import { useCountdown } from '../hooks/useCountdown'
import { useToday } from '../hooks/useToday'
import { formatHms } from '../lib/format'

/** Time until the London midnight reset (ADR-0007). */
export function NextDaily({ className }: { className?: string }) {
  const { clock } = useApp()
  useToday() // re-renders at the reset so the deadline moves to the next day
  const endsAt = nextDailyResetAt(clock.now())
  const remaining = useCountdown(endsAt)
  return (
    <p className={className}>
      Next Daily in{' '}
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatHms(remaining ?? 0)}</span>
      <br />
      New questions at midnight UK time.
    </p>
  )
}

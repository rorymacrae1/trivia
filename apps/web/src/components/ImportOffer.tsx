import { useState } from 'react'
import { Button } from './Button'
import { Card } from './Card'
import styles from './ImportOffer.module.css'

export interface ImportOfferProps {
  /** Rounds played on this device before the update. */
  count: number
  /** Resolves with how many rounds the server now has; rejects when they couldn't be sent. */
  onAccept: () => Promise<{ imported: number; rejected: number }>
  onDecline: () => Promise<void>
  className?: string
}

type Phase =
  | { kind: 'offer' }
  | { kind: 'working' }
  | { kind: 'done'; imported: number; rejected: number }
  | { kind: 'failed' }
  | { kind: 'gone' }

const rounds = (n: number) => `${n} ${n === 1 ? 'round' : 'rounds'}`

/** ADR-0009 §6: a one-time offer to bring the prototype's history into the player's server profile. */
export function ImportOffer({ count, onAccept, onDecline, className }: ImportOfferProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'offer' })
  if (phase.kind === 'gone') return null

  const accept = async () => {
    setPhase({ kind: 'working' })
    try {
      setPhase({ kind: 'done', ...(await onAccept()) })
    } catch {
      setPhase({ kind: 'failed' })
    }
  }
  const decline = async () => {
    setPhase({ kind: 'gone' })
    await onDecline()
  }

  return (
    <Card
      as="section"
      className={[styles.offer, className].filter(Boolean).join(' ')}
      aria-labelledby="import-title"
    >
      <h2 id="import-title" className={styles.title}>
        {phase.kind === 'done' ? 'Your rounds are here' : 'Bring your past rounds?'}
      </h2>
      <p className={styles.body} role="status">
        {phase.kind === 'done'
          ? `Added ${rounds(phase.imported)} to your history and stats.${
              phase.rejected > 0
                ? ` ${rounds(phase.rejected)} couldn't be read and ${phase.rejected === 1 ? 'was' : 'were'} left out.`
                : ''
            }`
          : phase.kind === 'failed'
            ? "Couldn't bring them over just now. Try again in a moment."
            : `You've played ${rounds(count)} on this device. Add them to your history and stats. Streaks start fresh.`}
      </p>
      {phase.kind === 'done' ? (
        <Button variant="secondary" onClick={() => setPhase({ kind: 'gone' })}>
          Done
        </Button>
      ) : (
        <div className={styles.actions}>
          <Button onClick={accept} disabled={phase.kind === 'working'}>
            {phase.kind === 'working' ? 'Bringing them over…' : 'Bring them over'}
          </Button>
          <Button variant="ghost" onClick={decline} disabled={phase.kind === 'working'}>
            No thanks
          </Button>
        </div>
      )}
    </Card>
  )
}

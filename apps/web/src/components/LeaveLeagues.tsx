import { useState } from 'react'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { Button } from './Button'
import { Dialog } from './Dialog'
import styles from './LeaveLeagues.module.css'

/** Takes a player out of leagues for good, so it is in Settings, not next to the table (ADR-0047). */
export function LeaveLeagues() {
  const { views, progress } = useApp()
  const status = useAsync(async () => (await views.league()).status, 'leave-leagues').data
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'idle' | 'leaving' | 'failed' | 'left'>('idle')
  const leave = async () => {
    setState('leaving')
    try {
      await views.leaveLeague()
      await progress.clearLeaguePlace()
      setAsking(false)
      setState('left')
    } catch {
      setState('failed')
    }
  }
  if (state === 'left') return <p role="status">You've left leagues.</p>
  if (status !== 'active' && status !== 'waiting') return null
  return (
    <>
      <Button variant="ghost" onClick={() => setAsking(true)}>
        Leave leagues
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} titleId="leave-title">
        <div className={styles.stack}>
          <h2 id="leave-title" className={styles.title}>
            Leave leagues?
          </h2>
          <p className={styles.body}>
            Your name comes off the board and your league results are deleted. If you join again,
            you start in Bronze. Your rounds, streak and anything you've earned stay.
          </p>
          {state === 'failed' ? <p role="alert">Couldn't leave just now. Try again.</p> : null}
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={leave} disabled={state === 'leaving'}>
              Leave
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  )
}

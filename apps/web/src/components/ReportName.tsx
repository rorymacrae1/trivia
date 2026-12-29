import { useId, useState } from 'react'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { useApp } from '../hooks/useApp'
import styles from './ReportName.module.css'

export interface Props {
  names: readonly string[]
  /** Which league's name it is: the main league's, or one of the private leagues' (ADR-0041). */
  kind: 'main' | 'private'
  onReported: () => void
}

/** Reports a typed name on a board. The player gets a made-up name at once (ADR-0041). */
export function ReportName({ names, kind, onReported }: Props) {
  const { views } = useApp()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'busy' | 'failed'>('idle')
  const show = () => {
    setName('')
    setState('idle')
    setOpen(true)
  }
  const report = async () => {
    if (state === 'sending') return
    setState('sending')
    try {
      if (!(await (kind === 'main' ? views.reportName(name) : views.reportPrivateName(name))))
        return setState('busy')
      setOpen(false)
      onReported()
    } catch {
      setState('failed')
    }
  }
  return (
    <div className={styles.leave}>
      <Button variant="ghost" onClick={show}>
        Report a name
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} titleId={`${id}-title`}>
        <h2 id={`${id}-title`} className={styles.h2}>
          Report a name
        </h2>
        <p className={styles.dialogBody}>
          Report a name that's rude, unkind or gives away who someone is. That player gets a made-up
          name straight away. We don't tell them who reported it.
        </p>
        <label htmlFor={`${id}-name`} className={styles.label}>
          Which name?
        </label>
        <select
          id={`${id}-name`}
          className={styles.select}
          value={name}
          onChange={(e) => setName(e.target.value)}
        >
          <option value="">Pick a name</option>
          {names.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        {state === 'busy' ? (
          <p role="alert">You've reported a few names today. Try again tomorrow.</p>
        ) : state === 'failed' ? (
          <p role="alert">Couldn't send that just now. Try again.</p>
        ) : null}
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={report} disabled={name === ''} aria-disabled={state === 'sending'}>
            Report
          </Button>
        </div>
      </Dialog>
    </div>
  )
}

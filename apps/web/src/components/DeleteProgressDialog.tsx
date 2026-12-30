import { useState } from 'react'
import { useAccount } from '../hooks/useAccount'
import { useApp } from '../hooks/useApp'
import { useReminder } from '../hooks/useReminder'
import { Button } from './Button'
import styles from './DeleteProgressDialog.module.css'
import { Dialog } from './Dialog'

/** Where the browser goes once an account is gone; `SignInNotice` says what happened. */
export const DELETED_URL = '/?account=deleted'

/** Where the player's progress is, which decides what goes with it. */
export type Kept = 'device' | 'guest' | 'account'

const warning = (achievements: string): Record<Kept, string> => ({
  device: "This clears your history and streak on this device. It can't be undone.",
  guest: `This deletes your history, streak${achievements} and guest account. It can't be undone.`,
  account: `This deletes your history, streak${achievements}, league place and account. It can't be undone.`,
})

interface Props {
  open: boolean
  title: string
  action: string
  kept: Kept
  onClose: () => void
  onDeleted: () => void
}

/** Deletes everything kept about the player, once they confirm. */
export function DeleteProgressDialog({ open, title, action, kept, onClose, onDeleted }: Props) {
  const { views, progress } = useApp()
  const { features } = useAccount()
  const { forget } = useReminder()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const close = () => {
    setFailed(false)
    onClose()
  }

  const confirm = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await views.resetProgress()
    } catch {
      setFailed(true)
      setBusy(false)
      return
    }
    // The server has forgotten the reminder and the league place, so this browser does too.
    await forget()
    await progress.clearLeaguePlace().catch(() => {})
    setBusy(false)
    onDeleted()
  }

  return (
    <Dialog open={open} onClose={close} titleId="delete-title">
      <h2 id="delete-title" className={styles.title}>
        {title}
      </h2>
      <p className={styles.body}>{warning(features?.achievements ? ', achievements' : '')[kept]}</p>
      {failed ? (
        <p role="alert">Couldn't delete it just now. Nothing has changed. Try again.</p>
      ) : null}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={close}>
          Cancel
        </Button>
        <Button variant="danger" onClick={() => void confirm()} disabled={busy}>
          {action}
        </Button>
      </div>
    </Dialog>
  )
}

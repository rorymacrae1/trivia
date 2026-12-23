import { useOnline } from '../hooks/useOnline'
import { cx } from './cx'
import styles from './Notice.module.css'

export function OfflineNotice({ className }: { className?: string | undefined }) {
  if (useOnline()) return null
  return (
    <p className={cx(styles.notice, className)} role="status">
      You're offline. You need a connection to play a round.
    </p>
  )
}

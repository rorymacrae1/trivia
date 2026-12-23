import { useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { applyUpdate, isUpdateReady, subscribeUpdate } from '../lib/appUpdate'
import { Button } from './Button'
import { cx } from './cx'
import styles from './Notice.module.css'

/** Home and the results pages: the player is between rounds there (ADR-0013 §1). */
const BETWEEN_ROUNDS = /^\/$|^\/play\/[^/]+\/results(\/|$)|^\/daily\/[^/]+\/summary$/

export function UpdateNotice({ className }: { className?: string | undefined }) {
  const ready = useSyncExternalStore(subscribeUpdate, isUpdateReady)
  const { pathname } = useLocation()
  if (!ready || !BETWEEN_ROUNDS.test(pathname)) return null
  return (
    <div className={cx(styles.notice, styles.withAction, className)}>
      <p role="status">A new version is ready.</p>
      <Button variant="secondary" onClick={applyUpdate}>
        Update
      </Button>
    </div>
  )
}

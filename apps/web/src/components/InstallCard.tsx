import { useState, useSyncExternalStore } from 'react'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { useToday } from '../hooks/useToday'
import { installRoute, promptInstall, subscribeInstall } from '../lib/install'
import { Button } from './Button'
import { Card } from './Card'
import { cx } from './cx'
import styles from './InstallCard.module.css'

/** Someone who came back for a second Daily has a reason to keep the app. */
const MIN_DAILIES = 2
const QUIET_MS = 30 * 24 * 60 * 60 * 1000

/** Offers to install the app (ADR-0013 §1): the browser's prompt, or the steps on iPhone and iPad. Else nothing. */
export function InstallCard({ className }: { className?: string | undefined }) {
  const app = useApp()
  const today = useToday()
  const route = useSyncExternalStore(subscribeInstall, installRoute)
  const [closed, setClosed] = useState(false)
  const due = useAsync(
    async () => {
      if (!route) return false
      const dismissedAt = await app.progress.getInstallDismissedAt()
      if (dismissedAt !== null && app.clock.now() - dismissedAt < QUIET_MS) return false
      return (await app.views.stats(today)).dailiesCompleted >= MIN_DAILIES
    },
    `install:${route ?? ''}:${today}`,
  ).data
  if (!route || !due || closed) return null

  const dismiss = async () => {
    setClosed(true)
    await app.progress.saveInstallDismissedAt(app.clock.now())
  }
  const install = async () => {
    if (!(await promptInstall())) await dismiss()
  }

  return (
    <Card as="section" className={cx(styles.card, className)} aria-labelledby="install-title">
      <h2 id="install-title" className={styles.title}>
        Put Top 10 on your {route === 'ios' ? 'Home Screen' : 'device'}
      </h2>
      <p className={styles.body}>Open it like any other app, full screen.</p>
      {route === 'ios' ? (
        <ol className={styles.steps}>
          <li>
            Tap <strong>Share</strong>. If you can't see it, tap the three dots by the address bar
            first.
          </li>
          <li>
            Scroll down and tap <strong>Add to Home Screen</strong>.
          </li>
          <li>
            Tap <strong>Add</strong>.
          </li>
        </ol>
      ) : null}
      <div className={styles.actions}>
        {route === 'prompt' ? <Button onClick={install}>Install app</Button> : null}
        <Button variant="ghost" onClick={dismiss}>
          Not now
        </Button>
      </div>
    </Card>
  )
}

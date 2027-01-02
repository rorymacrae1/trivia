import { useState, useSyncExternalStore } from 'react'
import { useAccount } from '../hooks/useAccount'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { useCountShown } from '../hooks/useCountShown'
import { useToday } from '../hooks/useToday'
import { installRoute, promptInstall, subscribeInstall } from '../lib/install'
import { Button } from './Button'
import { Card } from './Card'
import { cx } from './cx'
import { OFFER_QUIET_MS } from './promptRules'
import { InstallSteps } from './InstallSteps'
import styles from './InstallCard.module.css'

/** Offers to install the app (ADR-0013 §1): the browser's prompt, or the steps on iPhone and iPad. Else nothing. */
export function InstallCard({ className }: { className?: string | undefined }) {
  const app = useApp()
  const today = useToday()
  const reminders = Boolean(useAccount().features?.reminderKey)
  const route = useSyncExternalStore(subscribeInstall, installRoute)
  const [closed, setClosed] = useState(false)
  const due = useAsync(
    async () => {
      if (!route) return false
      const dismissedAt = await app.progress.getInstallDismissedAt()
      if (dismissedAt !== null && app.clock.now() - dismissedAt < OFFER_QUIET_MS) return false
      // Offered from the first finished round: someone who has played has a reason to keep the app.
      return (await app.views.stats(today)).stats.rounds >= 1
    },
    `install:${route ?? ''}:${today}`,
  ).data
  const shown = route !== null && due === true && !closed
  useCountShown('install', shown)
  if (!shown) return null
  const ios = route === 'ios'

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
        {ios && reminders
          ? 'Get a daily reminder from Tengle'
          : `Put Tengle on your ${ios ? 'Home Screen' : 'device'}`}
      </h2>
      <p className={styles.body}>
        {ios && reminders
          ? 'Add it to your Home Screen, open it from there, and turn the reminder on.'
          : 'Open it like any other app, full screen.'}
      </p>
      {ios ? <InstallSteps /> : null}
      <div className={styles.actions}>
        {route === 'prompt' ? <Button onClick={install}>Install app</Button> : null}
        <Button variant="ghost" onClick={dismiss}>
          Not now
        </Button>
      </div>
    </Card>
  )
}

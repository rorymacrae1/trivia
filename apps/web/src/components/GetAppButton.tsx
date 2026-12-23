import { useState, useSyncExternalStore } from 'react'
import { installRoute, promptInstall, subscribeInstall } from '../lib/install'
import { Button } from './Button'
import { Dialog } from './Dialog'
import styles from './GetAppButton.module.css'
import { Icon } from './Icon'
import { InstallSteps } from './InstallSteps'

/**
 * Always there in a browser that can install the app (ADR-0013 §1), from the first visit: the browser's own prompt,
 * or the steps on iPhone and iPad. Nothing inside the installed app.
 */
export function GetAppButton({ className }: { className?: string | undefined }) {
  const route = useSyncExternalStore(subscribeInstall, installRoute)
  const [showSteps, setShowSteps] = useState(false)
  if (!route) return null
  return (
    <>
      <Button
        variant="ghost"
        className={className}
        onClick={() => (route === 'ios' ? setShowSteps(true) : void promptInstall())}
      >
        <Icon name="download" size={20} />
        Get the app
      </Button>
      {route === 'ios' ? (
        <Dialog open={showSteps} onClose={() => setShowSteps(false)} titleId="get-app-title">
          <div className={styles.body}>
            <h2 id="get-app-title" className={styles.title}>
              Add Top 10 to your Home Screen
            </h2>
            <InstallSteps />
            <Button variant="secondary" onClick={() => setShowSteps(false)}>
              Close
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  )
}

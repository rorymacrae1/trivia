import { useEffect, useId, useState } from 'react'
import { useApp } from '../hooks/useApp'
import { useAccount } from '../hooks/useAccount'
import { useCountShown } from '../hooks/useCountShown'
import { count } from '../lib/usage'
import { currentPush, pushSupport, subscribePush, unsubscribePush } from '../lib/push'
import { Button } from './Button'
import { Card } from './Card'
import styles from './ReminderCard.module.css'

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6) // 06:00 to 22:00
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`
const DEFAULT_HOUR = 8

type Status = '' | 'saved' | 'off' | 'denied' | 'failed'
const STATUS: Record<Exclude<Status, ''>, string> = {
  saved: "Saved. We'll remind you on days you haven't finished the Daily.",
  off: 'Reminders are off.',
  denied:
    'Notifications are blocked for this site. Allow them in your browser settings to turn this on.',
  failed: "Couldn't change the reminder. Try again.",
}

/** ADR-0028: a daily reminder by notification, at a UK hour the player picks. Hidden when the server has it off. */
export function ReminderCard({
  className,
  heading: Heading = 'h2',
}: {
  className?: string
  /** `h3` inside a section that has its own heading. */
  heading?: 'h2' | 'h3'
}) {
  const app = useApp()
  const key = useAccount().features?.reminderKey ?? null
  const support = pushSupport()
  const [on, setOn] = useState<boolean | null>(null)
  const [hour, setHour] = useState(DEFAULT_HOUR)
  const [status, setStatus] = useState<Status>('')
  const [busy, setBusy] = useState(false)
  const id = useId()

  useEffect(() => {
    if (!key || support !== 'supported') return
    let live = true
    void Promise.all([currentPush(), app.progress.loadSettings()]).then(([sub, settings]) => {
      if (!live) return
      setOn(sub !== null && settings.reminderHour !== null)
      if (settings.reminderHour !== null) setHour(settings.reminderHour)
    })
    return () => {
      live = false
    }
  }, [key, support, app.progress])

  useCountShown('reminder', key !== null && support === 'supported' && on === false)

  if (!key || support === 'unsupported') return null

  if (support === 'install-first') {
    return (
      <Card className={className}>
        <Heading className={styles.head}>Get a daily reminder</Heading>
        <p className={styles.body}>
          On iPhone and iPad, add Tengle to your Home Screen first: tap Share, then Add to Home
          Screen. Open it from there to turn reminders on.
        </p>
      </Card>
    )
  }
  if (on === null) return null

  const remember = async (h: number | null) => {
    const settings = await app.progress.loadSettings()
    await app.progress.saveSettings({ ...settings, reminderHour: h })
  }

  const turnOn = async () => {
    setBusy(true)
    setStatus('')
    try {
      const res = await subscribePush(key)
      if (!res.ok) {
        count({ event: 'reminder', detail: 'blocked' })
        return setStatus('denied')
      }
      await app.views.saveReminder(res.subscription, hour)
      await remember(hour)
      // Not when a reminder that is already on moves to another hour.
      if (!on) count({ event: 'reminder', detail: 'set' })
      setOn(true)
      setStatus('saved')
    } catch {
      setStatus('failed')
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async () => {
    setBusy(true)
    setStatus('')
    try {
      const endpoint = await unsubscribePush()
      if (endpoint) await app.views.removeReminder(endpoint)
      await remember(null)
      count({ event: 'reminder', detail: 'stopped' })
      setOn(false)
      setStatus('off')
    } catch {
      setStatus('failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={className}>
      <Heading className={styles.head}>
        {on ? `Daily reminder at ${clock(hour)}` : 'Get a daily reminder'}
      </Heading>
      <p className={styles.body}>
        {on
          ? 'UK time, only on days you haven’t finished the Daily.'
          : 'A notification when you haven’t played yet. Never more than one a day.'}
      </p>
      <div className={styles.row}>
        <label htmlFor={id} className={styles.label}>
          Time (UK)
        </label>
        <select
          id={id}
          className={styles.select}
          value={hour}
          disabled={busy}
          onChange={(e) => setHour(Number(e.target.value))}
        >
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {clock(h)}
            </option>
          ))}
        </select>
        <Button variant="secondary" onClick={() => void turnOn()} disabled={busy}>
          {on ? 'Change time' : 'Remind me'}
        </Button>
        {on ? (
          <Button variant="ghost" onClick={() => void turnOff()} disabled={busy}>
            Turn off
          </Button>
        ) : null}
      </div>
      <p role="status" className={styles.status}>
        {status ? STATUS[status] : ''}
      </p>
    </Card>
  )
}

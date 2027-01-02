import { useEffect, useId, useState } from 'react'
import { londonHourOf } from '@t10/domain'
import { ApiError } from '../data/api/client'
import { useApp } from '../hooks/useApp'
import { useAccount } from '../hooks/useAccount'
import { useAsync } from '../hooks/useAsync'
import { useCountShown } from '../hooks/useCountShown'
import { useReminder } from '../hooks/useReminder'
import { count } from '../lib/usage'
import { currentPush, pushSupport, subscribePush, unsubscribePush } from '../lib/push'
import { Button } from './Button'
import { Card } from './Card'
import { HomeScreenNote } from './HomeScreenNote'
import { OFFER_QUIET_MS } from './promptRules'
import styles from './ReminderCard.module.css'

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6) // 06:00 to 22:00
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`
const DEFAULT_HOUR = 8

type Status = '' | 'saved' | 'tomorrow' | 'off' | 'denied' | 'failed'
const STATUS: Record<Exclude<Status, ''>, string> = {
  saved: "Saved. We'll remind you on days you haven't finished the Daily.",
  // The hour's reminders go out as it starts, so this hour's have gone.
  tomorrow: "Saved. Reminders start tomorrow, on days you haven't finished the Daily.",
  off: 'Reminders are off.',
  denied:
    'Notifications are blocked for this site. Allow them in your browser settings to turn this on.',
  failed: "Couldn't change the reminder. Try again.",
}

/** ADR-0028: a daily reminder by notification, at a UK hour the player picks. Hidden when the server has it off. */
export function ReminderCard({
  className,
  heading: Heading = 'h2',
  explain = false,
  offer = false,
}: {
  className?: string
  /** `h3` inside a section that has its own heading. */
  heading?: 'h2' | 'h3'
  /** Says so when this browser can't show reminders, where someone may be looking for them. Else nothing. */
  explain?: boolean
  /**
   * An ask after playing (ADR-0028 §11): only while the reminder is off, with a "Not now", and nothing where it
   * can't be turned on in one tap. Settings keeps the full card.
   */
  offer?: boolean
}) {
  const app = useApp()
  const { account, features } = useAccount()
  const key = features?.reminderKey ?? null
  // A reminder belongs to someone who has played (the server refuses it otherwise).
  const unplayed = account?.kind === 'none'
  const { remember, forget } = useReminder()
  const support = pushSupport()
  const [on, setOn] = useState<boolean | null>(null)
  const [hour, setHour] = useState(DEFAULT_HOUR)
  const [status, setStatus] = useState<Status>('')
  const [busy, setBusy] = useState(false)
  const id = useId()
  const [closed, setClosed] = useState(false)
  // Undefined until read, so a card just put away doesn't flash up.
  const dismissed = useAsync(async () => {
    const at = await app.progress.getReminderDismissedAt()
    return at !== null && app.clock.now() - at < OFFER_QUIET_MS
  }, 'reminder-dismissed').data
  const blocked = support === 'supported' && Notification.permission === 'denied'
  // Once the player has answered, the card stays to say what happened.
  const withheld =
    offer && status === '' && (closed || dismissed !== false || blocked || support !== 'supported')

  useEffect(() => {
    if (!key || support !== 'supported') return
    let live = true
    const load = async () => {
      const [sub, settings] = await Promise.all([currentPush(), app.progress.loadSettings()])
      const saved = settings.reminderHour
      if (live) {
        setOn(sub !== null && saved !== null)
        if (saved !== null) setHour(saved)
      }
      if (sub === null || saved === null) return
      // Saved again, so it follows whoever is signed in here now. No session means whoever set it has gone.
      try {
        await app.views.saveReminder(sub.toJSON(), saved)
      } catch (e) {
        if (!(e instanceof ApiError && e.type === 'no_session')) return
        await forget()
        if (live) setOn(false)
      }
    }
    void load()
    return () => {
      live = false
    }
  }, [key, support, app.progress, app.views, forget])

  useCountShown(
    'reminder',
    key !== null && support === 'supported' && on === false && !unplayed && !withheld,
  )

  if (!key || withheld || (offer && status === '' && on !== false)) return null
  const note = (text: string) =>
    explain ? (
      <Card className={className}>
        <Heading className={styles.head}>Daily reminder</Heading>
        <p className={styles.body}>{text}</p>
      </Card>
    ) : null
  if (support === 'unsupported') {
    return note("This browser can't show reminders. Try Chrome, Edge, Firefox or Safari.")
  }

  if (support === 'install-first') {
    return (
      <Card className={className}>
        <Heading className={styles.head}>Get a daily reminder</Heading>
        <p className={styles.body}>
          On iPhone and iPad, add Tengle to your Home Screen first: tap Share, then Add to Home
          Screen. Open it from there to turn reminders on. <HomeScreenNote />
        </p>
      </Card>
    )
  }
  if (unplayed) return note('Play a round first, then you can set a reminder here.')
  if (on === null) return null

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
      setStatus(hour > londonHourOf(app.clock.now()) ? 'saved' : 'tomorrow')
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

  const notNow = async () => {
    setClosed(true)
    await app.progress.saveReminderDismissedAt(app.clock.now())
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
        {offer && !on ? (
          <Button variant="ghost" onClick={() => void notNow()} disabled={busy}>
            Not now
          </Button>
        ) : null}
      </div>
      <p role="status" className={styles.status}>
        {status ? STATUS[status] : ''}
      </p>
    </Card>
  )
}

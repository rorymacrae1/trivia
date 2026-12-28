import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { REPORT_DETAILS_MAX, REPORT_TITLE_MAX, ReportPage, type ReportDevice } from '@t10/contracts'
import { OPERATOR } from '../../app/operator'
import { Button, LinkButton } from '../../components/Button'
import { cx } from '../../components/cx'
import { DATA_SOURCE } from '../../data/source'
import { BOT_CHECK_FAILED } from '../../hooks/botCheck'
import { useApp } from '../../hooks/useApp'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useOnline } from '../../hooks/useOnline'
import { reportContext } from '../../lib/problemReport'
import styles from './ReportProblem.module.css'

const PAGE: Record<ReportPage, string> = {
  home: 'Home',
  daily: 'Daily',
  play_more: 'Play more',
  round: 'a round',
  results: 'round results',
  stats: 'Stats',
  league: 'League',
  settings: 'Settings',
  other: 'another page',
}
const DEVICE: Record<ReportDevice, string> = {
  iphone_ipad: 'iPhone or iPad',
  android: 'Android',
  windows: 'Windows',
  mac: 'Mac',
  other: 'other',
}
const FAILED = {
  busy: "We've had a lot of reports just now. Try again later, or email us.",
  bot: BOT_CHECK_FAILED,
  failed: "That didn't send. What you wrote is still here, so try again in a moment.",
}

const pageFrom = (state: unknown): ReportPage =>
  ReportPage.catch('other').parse((state as { page?: unknown } | null)?.page)

const email = <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>

/** Tell us something is broken (ADR-0038). */
export function ReportProblem() {
  useDocumentTitle('Report a problem · Tengle')
  const [sent, setSent] = useState(false)
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Report a problem</h1>
      {DATA_SOURCE !== 'api' ? (
        <p>Email {email} and tell us what went wrong.</p>
      ) : sent ? (
        <Sent onAgain={() => setSent(false)} />
      ) : (
        <Form onSent={() => setSent(true)} />
      )}
    </div>
  )
}

function Sent({ onAgain }: { onAgain: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null)
  // The form and its button have gone, so take focus to what replaced them.
  useEffect(() => ref.current?.focus(), [])
  return (
    <div className={styles.form}>
      <h2 ref={ref} tabIndex={-1} className={styles.sent}>
        Thanks, we've got it
      </h2>
      <p className={styles.hint}>
        We read every report. We can't reply to them, so if you'd like an answer, email {email}.
      </p>
      <div className={styles.actions}>
        <LinkButton to="/">Go home</LinkButton>
        <Button variant="secondary" onClick={onAgain}>
          Report something else
        </Button>
      </div>
    </div>
  )
}

function Form({ onSent }: { onSent: () => void }) {
  const { views } = useApp()
  const online = useOnline()
  const id = useId()
  const context = reportContext(pageFrom(useLocation().state))
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const detailsField = useRef<HTMLTextAreaElement>(null)
  const noTitle = missing && !title.trim()
  const noDetails = missing && !details.trim()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setMissing(true)
    if (!title.trim()) return titleField.current?.focus()
    if (!details.trim()) return detailsField.current?.focus()
    setBusy(true)
    try {
      const result = await views.reportProblem({
        title: title.trim(),
        details: details.trim(),
        ...context,
      })
      if (result.ok) return onSent()
      setError(FAILED[result.reason])
    } catch {
      setError(FAILED.failed)
    }
    setBusy(false)
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <p className={styles.hint}>
        Tell us what's broken and we'll look into it. If an answer or question looks wrong, use
        Report a mistake in your round's results instead.
      </p>
      <div className={styles.field}>
        <label htmlFor={`${id}-title`} className={styles.label}>
          What went wrong?
        </label>
        <input
          id={`${id}-title`}
          ref={titleField}
          className={styles.input}
          placeholder="The timer stopped"
          autoComplete="off"
          maxLength={REPORT_TITLE_MAX}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={noTitle || undefined}
          aria-describedby={noTitle ? `${id}-title-error` : undefined}
        />
        {noTitle ? (
          <p id={`${id}-title-error`} className={styles.error}>
            Say what went wrong in a few words.
          </p>
        ) : null}
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-details`} className={styles.label}>
          What happened?
        </label>
        <p id={`${id}-hint`} className={styles.hint}>
          What were you doing, and what did you expect? Please leave out personal details. Links are
          removed.
        </p>
        <textarea
          id={`${id}-details`}
          ref={detailsField}
          className={cx(styles.input, styles.details)}
          rows={6}
          maxLength={REPORT_DETAILS_MAX}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          aria-invalid={noDetails || undefined}
          aria-describedby={cx(`${id}-hint`, noDetails && `${id}-details-error`)}
        />
        {noDetails ? (
          <p id={`${id}-details-error`} className={styles.error}>
            Tell us a little about what happened.
          </p>
        ) : null}
      </div>
      <p className={styles.hint}>
        We'll also send the page you came from ({PAGE[context.page]}), your type of device (
        {DEVICE[context.device]}
        {context.installed ? ', installed app' : ''}) and the game's version. Nothing says who you
        are. <Link to="/privacy">Privacy notice</Link>
      </p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy || !online}>
        Send report
      </Button>
    </form>
  )
}

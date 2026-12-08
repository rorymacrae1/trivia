import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button, LinkButton } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { categories } from '../../data/categories'
import { durationFor } from '../../domain'
import { inspectRound, startRound } from '../../hooks/game'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatClock, formatDuration } from '../../lib/format'
import { parseRoundId } from '../../lib/roundId'
import styles from './RoundIntro.module.css'

const questionsRule = { figure: '6', text: '6 questions.' }
const pointsRule = { figure: '#7', text: 'Position in the Top 10 is your points.' }

export function RoundIntro() {
  const { roundId = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const app = useApp()
  const meta = parseRoundId(roundId)
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState(false)
  const inspection = useAsync(() => inspectRound(app, roundId), roundId).data
  useDocumentTitle(
    meta.valid ? `${meta.eyebrow} · Top 10 Trivia` : 'Round not found · Top 10 Trivia',
  )

  if (!meta.valid || inspection?.kind === 'invalid') {
    return (
      <EmptyState
        title="Round not found"
        body="This round has expired or doesn't exist."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }
  if (!inspection) return null

  if (inspection.kind === 'played') {
    const { result } = inspection
    const last = meta.nextDifficulty === null
    return (
      <EmptyState
        title="Done for today"
        body={`You've played this round. Your score was ${result.score} / ${result.maxScore}.`}
        action={
          <LinkButton to={last ? `/daily/${result.dateKey}/summary` : '/daily'}>
            {last ? 'View summary' : 'Back to Daily'}
          </LinkButton>
        }
      />
    )
  }
  if (inspection.kind === 'locked') {
    const previous = parseRoundId(`daily-${inspection.previous}`).difficultyLabel
    return (
      <EmptyState
        title="Not yet"
        body={`Finish ${previous} first.`}
        action={<LinkButton to="/daily">Back to Daily</LinkButton>}
      />
    )
  }
  if (inspection.kind === 'blocked') {
    return (
      <EmptyState
        title="Round in progress"
        body="Finish your Daily round first. The clock is still running."
        action={<LinkButton to={`/play/${inspection.resumeId}/intro`}>Go to it</LinkButton>}
      />
    )
  }

  const resumed = inspection.kind === 'resume'
  const relaxed = resumed ? inspection.remainingMs === null : params.get('relaxed') === '1'
  const clock = meta.difficulty ? formatDuration(durationFor(meta.difficulty)) : ''
  const rules = [
    questionsRule,
    relaxed
      ? { figure: '∞', text: 'No clock. Skip and come back as you like.' }
      : {
          figure: clock,
          text: `One ${clock} clock for the whole round. Skipped questions come back.`,
        },
    pointsRule,
  ]

  const start = async () => {
    setStarting(true)
    setFailed(false)
    const fromUrl = params.get('cats')?.split(',').filter(Boolean)
    const saved = (await app.progress.loadSettings()).lastUnlimited
    const ok = await startRound(app, roundId, {
      categories: fromUrl ?? saved?.categories ?? categories.map((c) => c.id),
      relaxed,
    })
    if (ok) navigate(`/play/${roundId}`)
    else {
      setFailed(true)
      setStarting(false)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.lead}>
        <p className={styles.eyebrow}>{meta.eyebrow}</p>
        <h1 className={styles.title}>Ready?</h1>
        {resumed && inspection.remainingMs !== null ? (
          <p className={styles.resume}>
            You left mid-round. {formatClock(inspection.remainingMs)} remain.
          </p>
        ) : null}
        <p className={styles.note}>
          {relaxed
            ? 'Relaxed round: there is no clock.'
            : "The clock starts when you press Start. It doesn't pause."}
        </p>
        {failed ? (
          <p className={styles.note} role="alert">
            Not enough questions for that mix. Go back and change your choices.
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button size="lg" variant="gold" onClick={start} disabled={starting}>
            {resumed ? 'Resume round' : 'Start round'}
          </Button>
          <Link to="/how-to-play" className={styles.help}>
            How to play
          </Link>
        </div>
      </div>

      <ul className={styles.rules} aria-label="Rules">
        {rules.map((r) => (
          <li key={r.figure} className={styles.rule}>
            <span className={styles.figure} aria-hidden="true">
              {r.figure}
            </span>
            <span className={styles.ruleText}>{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

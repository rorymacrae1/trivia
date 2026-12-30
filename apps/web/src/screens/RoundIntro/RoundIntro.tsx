import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button, LinkButton } from '../../components/Button'
import { Countdown } from '../../components/Countdown'
import { EmptyState } from '../../components/EmptyState'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { durationFor, formatPoints } from '@t10/domain'
import { BOT_CHECK_FAILED } from '../../hooks/botCheck'
import type { StartOutcome } from '../../hooks/rounds/types'
import { useApp } from '../../hooks/useApp'
import { useChallenge } from '../../hooks/useChallenge'
import { useOnline } from '../../hooks/useOnline'
import { useAsync } from '../../hooks/useAsync'
import { useToday } from '../../hooks/useToday'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatClock, formatDuration } from '../../lib/format'
import { prefersReducedMotion } from '../../lib/motion'
import { parseRoundId } from '../../lib/roundId'
import styles from './RoundIntro.module.css'

type StartFailure = Extract<StartOutcome, { kind: 'failed' }>['reason']

const FAILURE: Record<StartFailure, string> = {
  pool: 'Not enough questions for that mix. Go back and change your choices.',
  played: "You've already played this round.",
  unavailable: "This round isn't available right now.",
  bot: BOT_CHECK_FAILED,
  error: "Couldn't start the round. Check your connection and try again.",
}

const questionsRule = { figure: '6', text: '6 questions.' }
const LEVEL_RULES: Partial<Record<string, { figure: string; text: string }>> = {
  easy: {
    figure: '+1',
    text: 'Miss a question? Guess again, once. Plus one help a round: 30 more seconds or a clue.',
  },
  medium: { figure: '+1', text: 'One second guess if you miss the Top 10.' },
  hard: {
    figure: '0',
    text: "A miss sets your score back to 0. Not sure? Skip. You don't have to answer them all.",
  },
}
const pointsRule = { figure: '#10', text: '#10 scores 10 points. #1 scores only 1.' }

export function RoundIntro() {
  const { roundId = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const online = useOnline()
  const app = useApp()
  const meta = parseRoundId(roundId)
  const [starting, setStarting] = useState(false)
  const [counting, setCounting] = useState(false)
  const [failed, setFailed] = useState<StartFailure | null>(null)
  // Fetched while the player reads the rules, so nothing but the questions is left to load after the 3-2-1. A
  // failure is ignored here: the route asks again.
  useEffect(() => {
    void import('../Gameplay/Gameplay').catch(() => {})
  }, [])
  const today = useToday()
  const challenge = useChallenge(meta.mode === 'daily' ? today : meta.catchUpDate)
  const toBeat =
    meta.difficulty && meta.difficulty !== 'mixed' ? challenge?.scores[meta.difficulty] : undefined
  const inspected = useAsync(async () => {
    const inspection = await app.rounds.inspect(roundId)
    if (inspection.kind !== 'played' || meta.mode !== 'daily') return { inspection, doneDay: null }
    // Only decides where a played level leads, so a failure here must not hide that it's played.
    const day = await app.views.dailyLevels(today).catch(() => null)
    const done = day !== null && day.levels.every((l) => l.state === 'played')
    return { inspection, doneDay: done ? day.dateKey : null }
  }, roundId)
  const inspection = inspected.data?.inspection
  useDocumentTitle(meta.valid ? `${meta.eyebrow} · Tengle` : 'Round not found · Tengle')

  // The connection went during the 3-2-1. The round isn't created yet, so nothing is lost: back to Start.
  if (counting && !starting && !online) setCounting(false)

  if (!meta.valid || inspection?.kind === 'invalid') {
    return (
      <EmptyState
        title="Round not found"
        body="This round has expired or doesn't exist."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }
  if (inspected.error) {
    if (!online) return <LoadFailed onRetry={inspected.reload} />
    return (
      <EmptyState
        title="Can't reach the game"
        body="Check your connection and try again."
        action={<Button onClick={inspected.reload}>Try again</Button>}
      />
    )
  }
  if (!inspection) return <Loading />
  // Every level is done: the summary, as on the Daily page.
  if (inspected.data?.doneDay) {
    return (
      <>
        <Navigate replace to={`/daily/${inspected.data.doneDay}/summary`} />
        <Loading />
      </>
    )
  }

  const catchUp = meta.mode === 'catchup'
  if (catchUp && (inspection.kind === 'played' || inspection.kind === 'unavailable')) {
    return (
      <EmptyState
        title={inspection.kind === 'played' ? 'Already played' : 'Catch-up closed'}
        body={
          inspection.kind === 'played'
            ? `Your score was ${formatPoints(inspection.score)}. Each past Daily can be played once.`
            : 'Only the last 3 Dailies are open for catch-up.'
        }
        action={<LinkButton to="/play-more">Back to Play more</LinkButton>}
      />
    )
  }
  if (inspection.kind === 'played') {
    const result = inspection
    const last = meta.nextDifficulty === null && result.dateKey !== null
    return (
      <EmptyState
        title="Done for today"
        body={`You've played this round. Your score was ${formatPoints(result.score)}.`}
        action={
          <LinkButton to={last ? `/daily/${result.dateKey}/summary` : '/daily'}>
            {last ? 'View summary' : 'Back to Daily'}
          </LinkButton>
        }
      />
    )
  }
  if (inspection.kind === 'unavailable') {
    return (
      <EmptyState
        title="Not ready yet"
        body="Today's round isn't out yet. Try again in a minute."
        action={<LinkButton to="/daily">Back to Daily</LinkButton>}
      />
    )
  }
  if (inspection.kind === 'blocked') {
    return (
      <EmptyState
        title="Round in progress"
        body="Finish the round you started first. The clock is still running."
        action={
          <LinkButton to={`/play/${inspection.resumeId}/intro`} needsConnection>
            Go to it
          </LinkButton>
        }
      />
    )
  }

  const resumed = inspection.kind === 'resume'
  const relaxed = resumed ? inspection.remainingMs === null : params.get('relaxed') === '1'
  const clock = meta.difficulty ? formatDuration(durationFor(meta.difficulty)) : ''
  const levelRule = LEVEL_RULES[meta.difficulty ?? '']
  const level =
    relaxed && meta.difficulty === 'easy'
      ? { figure: '+1', text: 'Miss a question? Guess again, once. Plus one clue a round.' }
      : levelRule
  const rules = [
    questionsRule,
    relaxed
      ? { figure: '∞', text: 'No clock. Skip and come back as you like.' }
      : {
          figure: clock,
          text: `One ${clock} clock for the whole round. Skipped questions come back.`,
        },
    pointsRule,
    ...(level ? [level] : []),
  ]

  /** The 3-2-1 comes first and the round is created after it, so the clock never runs during it. */
  const begin = () => {
    setFailed(null)
    if (resumed || prefersReducedMotion()) void start()
    else setCounting(true)
  }

  const start = async () => {
    setStarting(true)
    setFailed(null)
    const fromUrl = params.get('cats')?.split(',').filter(Boolean)
    const saved = (await app.progress.loadSettings()).lastUnlimited
    const all = fromUrl ?? saved?.categories
    const outcome = await app.rounds.start(roundId, {
      categories: all ?? (await app.views.categories()).map((c) => c.id),
      relaxed,
    })
    if (outcome.kind === 'started') navigate(outcome.playPath)
    else {
      setFailed(outcome.reason)
      setStarting(false)
      setCounting(false)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.lead}>
        <p className={styles.eyebrow}>{meta.eyebrow}</p>
        <h1 className={styles.title}>Ready?</h1>
        {toBeat !== undefined ? (
          <p className={styles.resume}>Your friend's score to beat: {toBeat}</p>
        ) : null}
        {resumed && inspection.remainingMs !== null ? (
          <p className={styles.resume}>
            You left mid-round. {formatClock(inspection.remainingMs)} remain.
          </p>
        ) : null}
        <p className={styles.note}>
          {relaxed
            ? 'Relaxed round: there is no clock.'
            : "The clock starts when you see the first question. It doesn't pause."}
        </p>
        {catchUp ? (
          <p className={styles.note}>
            This is practice. It won't change your streak or league points.
          </p>
        ) : null}
        {failed && online ? (
          <p className={styles.note} role="alert">
            {FAILURE[failed]}
          </p>
        ) : null}
        {counting ? (
          <Countdown
            label={meta.eyebrow}
            onDone={() => void start()}
            onCancel={() => setCounting(false)}
          />
        ) : (
          <div className={styles.actions}>
            <Button size="lg" variant="gold" needsConnection onClick={begin} disabled={starting}>
              {resumed ? 'Resume round' : 'Start round'}
            </Button>
            <Link to="/how-to-play" className={styles.help}>
              How to play
            </Link>
          </div>
        )}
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

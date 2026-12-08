import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { AnswerInput } from '../../components/AnswerInput'
import { Button, LinkButton } from '../../components/Button'
import { Chip } from '../../components/Chip'
import { EmptyState } from '../../components/EmptyState'
import { ProgressDots, type DotStatus } from '../../components/ProgressDots'
import { TimerRing } from '../../components/TimerRing'
import {
  QUESTIONS_PER_ROUND,
  roundDurationMs,
  roundReducer,
  roundScore,
  toFinalRecords,
  toSnapshot,
  type AnswerRecord,
  type RoundAction,
  type RoundState,
} from '../../domain'
import { loadRound, saveFinished } from '../../hooks/game'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useCountdown } from '../../hooks/useCountdown'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { feedbackFor, type FeedbackVM } from '../../lib/feedback'
import { parseRoundId } from '../../lib/roundId'
import { AnswerFeedback } from '../AnswerFeedback/AnswerFeedback'
import styles from './Gameplay.module.css'

const TOTAL = QUESTIONS_PER_ROUND

function milestone(remainingMs: number): string {
  const secs = Math.ceil(remainingMs / 1000)
  if (secs <= 0) return ''
  if (secs <= 5) return '5 seconds left.'
  if (secs <= 10) return '10 seconds left.'
  if (secs <= 30) return '30 seconds left.'
  return ''
}

export function Gameplay() {
  const { roundId = '' } = useParams()
  const app = useApp()
  const meta = parseRoundId(roundId)
  useDocumentTitle(`${meta.eyebrow || 'Round'} · Top 10 Trivia`)
  const loaded = useAsync(() => loadRound(app, roundId), roundId)

  if (!meta.valid) {
    return (
      <EmptyState
        title="Round not found"
        body="This round has expired or doesn't exist."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }
  const data = loaded.data
  if (!data) return null
  if (data.kind === 'finished') return <Navigate to={`/play/${roundId}/results`} replace />
  if (data.kind === 'none') return <Navigate to={`/play/${roundId}/intro`} replace />
  return <Round key={roundId} roundId={roundId} initial={data.state} />
}

function Round({ roundId, initial }: { roundId: string; initial: RoundState }) {
  const app = useApp()
  const navigate = useNavigate()
  const [state, setState] = useState(initial)
  const latest = useRef(initial)
  const [notice, setNotice] = useState<FeedbackVM | null>(null)
  const [noticeSeq, setNoticeSeq] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const bannerRef = useRef<HTMLDivElement>(null)

  const playing = state.phase === 'playing'
  const relaxed = state.config.timing === 'relaxed'
  const remaining = useCountdown(playing ? state.endsAt : null)

  const act = useCallback(
    (action: RoundAction) => {
      const prev = latest.current
      const next = roundReducer(prev, action)
      if (next === prev) return
      latest.current = next
      setState(next)
      if (next.phase === 'playing') {
        const snapshot = toSnapshot(next)
        if (snapshot) void app.progress.saveActive(snapshot)
      } else if (next.phase === 'finished') {
        void saveFinished(app, next).then(() => {
          if (next.endReason === 'completed')
            navigate(`/play/${roundId}/results`, { replace: true })
        })
      }
    },
    [app, navigate, roundId],
  )

  const expireIfDue = useCallback(
    () => act({ type: 'EXPIRE', now: app.clock.now() }),
    [act, app.clock],
  )

  useEffect(() => {
    if (!playing || state.endsAt === null) return
    const id = window.setTimeout(expireIfDue, Math.max(0, state.endsAt - app.clock.now()))
    return () => window.clearTimeout(id)
  }, [playing, state.endsAt, expireIfDue, app.clock])

  useEffect(() => {
    if (remaining === 0) expireIfDue()
  }, [remaining, expireIfDue])

  const index = state.current
  const duration = roundDurationMs(state.config)
  const finalRecords = toFinalRecords(state)
  const expired = state.phase === 'finished' && state.endReason === 'expired'
  const score = roundScore(state)

  useEffect(() => {
    if (expired) bannerRef.current?.focus()
    else inputRef.current?.focus()
  }, [index, expired])

  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

  const lockIn = (e: FormEvent) => {
    e.preventDefault()
    if (!state.draft.trim()) {
      setNotice({ kind: 'empty' })
      setNoticeSeq((n) => n + 1)
      return
    }
    setNotice(null)
    act({ type: 'SUBMIT', text: state.draft, now: app.clock.now() })
    inputRef.current?.focus()
  }

  const skip = () => {
    setNotice(null)
    act({ type: 'SKIP', now: app.clock.now() })
    inputRef.current?.focus()
  }

  const last = finalRecords
    .filter((_, i) => state.slots[i]?.status !== 'unanswered')
    .reduce<AnswerRecord | undefined>((a, r) => (!a || r.atMs >= a.atMs ? r : a), undefined)
  const feedback = notice ?? (playing && last ? feedbackFor(last) : null)

  const statuses: DotStatus[] = Array.from({ length: TOTAL }, (_, i) => {
    const rec = state.slots[i]?.record
    if (rec) return rec.points > 0 ? 'hit' : 'miss'
    return i === index && playing ? 'current' : 'todo'
  })
  const unanswered = finalRecords.filter(
    (r) => r.result.kind === 'unanswered' || r.result.kind === 'skipped',
  ).length
  const draftSubmitted = finalRecords.some(
    (r) => duration !== null && r.atMs >= duration && r.input !== '',
  )
  const shown = state.config.questions[index]
  const shownNumber = Math.min(index + 1, TOTAL)

  return (
    <div className={styles.layout}>
      <p className="sr-only" role="status" aria-live="polite">
        {relaxed || expired || remaining === null ? '' : milestone(remaining)}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {playing && shown
          ? `Question ${shownNumber} of ${TOTAL}: ${shown.prompt} ${shown.rankHint}`
          : ''}
      </p>

      <aside className={styles.rail}>
        <div className={styles.railTop}>
          <div className={styles.status}>
            <p className={styles.qn}>
              Question {shownNumber} of {TOTAL}
            </p>
            <ProgressDots statuses={statuses} label={`Question ${shownNumber} of ${TOTAL}`} />
            <p className={styles.score}>
              <span className={styles.scoreNum}>{score}</span> points
            </p>
          </div>
          {relaxed ? (
            <Chip tone="purple" className={styles.noClock}>
              No clock
            </Chip>
          ) : (
            <TimerRing remainingMs={playing ? (remaining ?? 0) : 0} totalMs={duration ?? 0} />
          )}
        </div>
        <ol className={styles.qlist} aria-hidden="true">
          {statuses.map((s, i) => {
            const rec = state.slots[i]?.record
            const skipped = state.slots[i]?.status === 'skipped'
            return (
              <li key={i} className={s === 'current' ? styles.qNow : undefined}>
                <span>Q{i + 1}</span>
                <span className={rec && rec.points > 0 ? styles.qHit : styles.qDim}>
                  {rec ? (rec.points > 0 ? `+${rec.points}` : '0') : skipped ? 'Skipped' : ''}
                </span>
              </li>
            )
          })}
        </ol>
      </aside>

      <section className={styles.stage} aria-label="Current question">
        <h1 className={styles.prompt}>{shown?.prompt}</h1>
        {shown ? <p className={styles.hint}>{shown.rankHint}</p> : null}

        {expired ? (
          <div className={styles.expired} ref={bannerRef} tabIndex={-1}>
            <h2 className={styles.expiredTitle}>Time's up.</h2>
            <p className={styles.expiredBody}>
              {draftSubmitted ? 'Your last answer was submitted. ' : ''}
              {unanswered > 0
                ? `${unanswered} ${unanswered === 1 ? 'question' : 'questions'} unanswered.`
                : ''}
            </p>
            <LinkButton to={`/play/${roundId}/results`} replace variant="gold" size="lg">
              See results
            </LinkButton>
          </div>
        ) : (
          <form className={styles.form} onSubmit={lockIn} noValidate>
            <AnswerFeedback feedback={feedback} token={noticeSeq + index} />
            <AnswerInput
              value={state.draft}
              onChange={(text) => {
                setNotice(null)
                act({ type: 'SET_DRAFT', text })
              }}
              describedBy="answer-help"
              inputRef={inputRef}
            />
            <p className={styles.helper} id="answer-help">
              One guess per question. Position N scores N points.
            </p>
            <div className={styles.actions}>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onMouseDown={keepFocus}
                onClick={skip}
              >
                Skip
              </Button>
              <Button
                type="submit"
                variant="gold"
                size="lg"
                aria-keyshortcuts="Enter"
                onMouseDown={keepFocus}
              >
                Lock in
              </Button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}

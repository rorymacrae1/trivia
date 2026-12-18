import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { AnswerInput } from '../../components/AnswerInput'
import { Button, LinkButton } from '../../components/Button'
import { Chip } from '../../components/Chip'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { ProgressDots, type DotStatus } from '../../components/ProgressDots'
import { TimerRing } from '../../components/TimerRing'
import {
  QUESTIONS_PER_ROUND,
  REST_MAX_MS,
  canSkip,
  pendingCount,
  remainingMs,
  roundDurationMs,
  roundReducer,
  roundScore,
  toSnapshot,
  type RoundAction,
  type RoundState,
} from '@t10/domain'
import { loadRound, saveFinished } from '../../hooks/game'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useCountdown } from '../../hooks/useCountdown'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { feedbackFor, type FeedbackVM } from '../../lib/feedback'
import { parseRoundId } from '../../lib/roundId'
import { AnswerFeedback } from '../AnswerFeedback/AnswerFeedback'
import { AnswerReveal } from '../../components/AnswerReveal'
import type { AnswerRecord } from '@t10/domain'
import styles from './Gameplay.module.css'

const TOTAL = QUESTIONS_PER_ROUND

/** Spoken once per band: half-time, the last 10 s and the last 5 s, so long rounds stay quiet. */
function milestone(remainingMs: number, totalMs: number): string {
  const secs = Math.ceil(remainingMs / 1000)
  if (secs <= 0) return ''
  if (secs <= 5) return '5 seconds left.'
  if (secs <= 10) return '10 seconds left.'
  if (remainingMs <= totalMs / 2) return `${Math.round(totalMs / 2000)} seconds left.`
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
  const [reveal, setReveal] = useState<{
    record: AnswerRecord
    previousScore: number
    questionIndex: number
    frozenRemaining: number | null
  } | null>(null)
  const revealingRef = useRef(false)
  const [confirming, setConfirming] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const bannerRef = useRef<HTMLDivElement>(null)

  const playing = state.phase === 'playing'
  const relaxed = state.config.timing === 'relaxed'
  const revealing = reveal !== null
  const remaining = useCountdown(playing && !revealing ? state.endsAt : null)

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
          if (next.endReason === 'completed' || next.endReason === 'ended')
            navigate(`/play/${roundId}/results`, { replace: true })
        })
      }
    },
    [app, navigate, roundId],
  )

  const expireIfDue = useCallback(() => {
    if (revealingRef.current) return
    act({ type: 'EXPIRE', now: app.clock.now() })
  }, [act, app.clock])

  useEffect(() => {
    if (!playing || revealing || state.endsAt === null) return
    const id = window.setTimeout(expireIfDue, Math.max(0, state.endsAt - app.clock.now()))
    return () => window.clearTimeout(id)
  }, [playing, revealing, state.endsAt, expireIfDue, app.clock])

  useEffect(() => {
    if (remaining === 0 && !revealingRef.current) expireIfDue()
  }, [remaining, expireIfDue])

  const index = reveal ? reveal.questionIndex : state.current
  const duration = roundDurationMs(state.config)
  const expired = state.phase === 'finished' && state.endReason === 'expired'
  const score = roundScore(state)

  useEffect(() => {
    if (expired) bannerRef.current?.focus()
    else inputRef.current?.focus()
  }, [index, expired])

  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

  const lockIn = (e: FormEvent) => {
    e.preventDefault()
    if (revealingRef.current) return
    if (!state.draft.trim()) {
      setNotice({ kind: 'empty' })
      setNoticeSeq((n) => n + 1)
      return
    }

    const now = app.clock.now()
    const previousScore = roundScore(state)
    const questionIndex = state.current
    // A scored answer starts a rest: the clock stops during the reveal (ADR-0010 §3a).
    const submitted = roundReducer(latest.current, {
      type: 'SUBMIT',
      text: state.draft,
      now,
    })
    if (submitted === latest.current) return

    const record = submitted.slots[questionIndex]?.record
    if (!record) return

    revealingRef.current = true
    latest.current = submitted
    setState(submitted)
    setNotice(null)
    setReveal({
      record,
      previousScore,
      questionIndex,
      frozenRemaining: remainingMs(submitted, now),
    })
    const snapshot = toSnapshot(submitted)
    if (snapshot) void app.progress.saveActive(snapshot)
  }

  const skip = () => {
    setNotice(null)
    act({ type: 'SKIP', now: app.clock.now() })
    inputRef.current?.focus()
  }

  const goBack = (target: number) => {
    setNotice(null)
    act({ type: 'GOTO', index: target, now: app.clock.now() })
    inputRef.current?.focus()
  }

  const pending = pendingCount(state.slots)
  const endRound = () => {
    setConfirming(false)
    setNotice(null)
    act({ type: 'FINISH', now: app.clock.now() })
  }

  // The most recent action, whether an answer or a skip, names its question.
  let lastAt = -1
  let lastFeedback: FeedbackVM | null = null
  state.slots.forEach((slot, i) => {
    const rec = slot.record
    const at = rec ? rec.atMs : slot.status === 'skipped' ? (slot.lastSkipAtMs ?? -1) : -1
    if (at < lastAt || at < 0) return
    lastAt = at
    lastFeedback = rec ? feedbackFor(rec, i + 1) : { kind: 'skipped', q: i + 1 }
  })
  const feedback = notice ?? (playing ? lastFeedback : null)

  const statuses: DotStatus[] = Array.from({ length: TOTAL }, (_, i) => {
    const slot = state.slots[i]
    if (i === index && (playing || reveal)) return 'current'
    if (slot?.record) return slot.record.points > 0 ? 'hit' : 'miss'
    return slot?.status === 'skipped' ? 'skipped' : 'todo'
  })
  const left = state.slots.filter((s) => s.status !== 'answered').length
  const draftSubmitted = state.slots.some(
    (s) => s.record && duration !== null && s.record.atMs >= duration && s.record.input !== '',
  )
  const shown = state.config.questions[index]
  const shownNumber = Math.min(index + 1, TOTAL)
  const revisit = playing && (state.slots[index]?.skips ?? 0) > 0
  const mayUseSkip = canSkip(state)
  const lastOne = 'Last one: answer it or end the round.'

  const revealComplete = useCallback(() => {
    if (!revealingRef.current) return
    revealingRef.current = false
    setReveal(null)
    queueMicrotask(() => inputRef.current?.focus())

    const current = latest.current
    if (current.phase === 'finished') {
      void saveFinished(app, current).then(() => {
        if (current.endReason === 'completed' || current.endReason === 'ended')
          navigate(`/play/${roundId}/results`, { replace: true })
      })
      return
    }
    // Ends the rest: the clock runs again, crediting at most REST_MAX_MS.
    act({ type: 'CONTINUE', now: app.clock.now() })
  }, [act, app, navigate, roundId])

  // The rest is capped: when it runs out the reveal closes and the clock restarts (ADR-0010 §3a).
  const pausedAt = state.pausedAt
  useEffect(() => {
    if (!revealing || pausedAt === null) return
    const id = window.setTimeout(
      revealComplete,
      Math.max(0, pausedAt + REST_MAX_MS - app.clock.now()),
    )
    return () => window.clearTimeout(id)
  }, [revealing, pausedAt, revealComplete, app.clock])

  return (
    <div className={styles.layout}>
      <p className="sr-only" role="status" aria-live="polite">
        {relaxed || expired || remaining === null || duration === null
          ? ''
          : milestone(remaining, duration)}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {playing && shown
          ? `${revisit ? `Back to question ${shownNumber} of ${TOTAL}, skipped earlier` : `Question ${shownNumber} of ${TOTAL}`}: ${shown.prompt} ${shown.rankHint} ${mayUseSkip ? '' : lastOne}`
          : ''}
      </p>

      <aside className={styles.rail}>
        <div className={styles.railTop}>
          <div className={styles.status}>
            <p className={styles.qn}>
              Question {shownNumber} of {TOTAL}
            </p>
            <ProgressDots
              statuses={statuses}
              label={`Question ${shownNumber} of ${TOTAL}`}
              onSelect={playing ? goBack : undefined}
            />
            <p className={styles.score}>
              <span className={styles.scoreNum}>{reveal ? reveal.previousScore : score}</span>{' '}
              points
            </p>
          </div>
          {relaxed ? (
            <Chip tone="purple" className={styles.noClock}>
              No clock
            </Chip>
          ) : (
            <TimerRing
              remainingMs={playing ? ((reveal ? reveal.frozenRemaining : remaining) ?? 0) : 0}
              totalMs={duration ?? 0}
            />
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
                  {reveal?.questionIndex === i ? (
                    <span className={styles.spinner} />
                  ) : rec ? (
                    rec.points > 0 ? (
                      `+${rec.points}`
                    ) : (
                      '0'
                    )
                  ) : skipped ? (
                    'Skipped'
                  ) : (
                    ''
                  )}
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
              {left > 0 ? `${left} ${left === 1 ? 'question' : 'questions'} left.` : ''}
            </p>
            <LinkButton to={`/play/${roundId}/results`} replace variant="gold" size="lg">
              See results
            </LinkButton>
          </div>
        ) : reveal ? (
          <AnswerReveal record={reveal.record} onComplete={revealComplete} />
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
              One guess per question. Position N scores N points.{' '}
              {mayUseSkip ? 'Skipped questions come back.' : lastOne}
            </p>
            <div className={styles.actions}>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onMouseDown={keepFocus}
                onClick={skip}
                disabled={!mayUseSkip}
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
            <Button
              type="button"
              variant="ghost"
              className={styles.endRound}
              onClick={() => (pending > 0 ? setConfirming(true) : endRound())}
            >
              End round
            </Button>
          </form>
        )}
      </section>

      {playing ? (
        <Dialog open={confirming} onClose={() => setConfirming(false)} titleId="end-title">
          <h2 id="end-title" className={styles.endTitle}>
            End the round?
          </h2>
          <p className={styles.endBody}>
            {left} {left === 1 ? 'question is' : 'questions are'} unanswered or skipped and will
            score 0.{relaxed ? '' : ' The clock keeps running.'}
          </p>
          <div className={styles.endActions}>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Keep playing
            </Button>
            <Button variant="danger" onClick={endRound}>
              End round
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}

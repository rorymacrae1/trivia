import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { AnswerInput } from '../../components/AnswerInput'
import { Button, LinkButton } from '../../components/Button'
import { Chip } from '../../components/Chip'
import { EmptyState } from '../../components/EmptyState'
import { ProgressDots, type DotStatus } from '../../components/ProgressDots'
import { TimerRing } from '../../components/TimerRing'
import { useCountdown } from '../../hooks/useCountdown'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { intParam } from '../../lib/format'
import { mockRound, parseRoundId, sampleFeedback, type FeedbackVM } from '../../mocks'
import { AnswerFeedback } from '../AnswerFeedback/AnswerFeedback'
import styles from './Gameplay.module.css'

const ROUND_MS = 60_000
const TOTAL = 6

function milestone(remainingMs: number): string {
  const secs = Math.ceil(remainingMs / 1000)
  if (secs <= 0) return "Time's up."
  if (secs <= 10) return '10 seconds left.'
  if (secs <= 30) return '30 seconds left.'
  return ''
}

const points = (f: FeedbackVM) => (f.kind === 'hit' ? f.rank : 0)

export function Gameplay() {
  const { roundId = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const meta = parseRoundId(roundId)
  useDocumentTitle(`${meta.eyebrow || 'Round'} · Top 10 Trivia`)

  const relaxed = params.get('relaxed') === '1'
  const startQuestion = intParam(params.get('q'), 1, 1, TOTAL)
  const frozen = params.get('t')
  const forcedExpiry = params.get('state') === 'expired'

  const [history, setHistory] = useState<FeedbackVM[]>(() =>
    mockRound.slice(0, startQuestion - 1).map((q) => q.outcome),
  )
  const [feedback, setFeedback] = useState<FeedbackVM | null>(() =>
    sampleFeedback(params.get('feedback')),
  )
  const [value, setValue] = useState(params.get('typed') === '1' ? 'Colora' : '')
  const [endsAt] = useState(() => Date.now() + ROUND_MS)
  const frozenMs = forcedExpiry
    ? 0
    : frozen !== null
      ? intParam(frozen, 60, 0, 60) * 1000
      : undefined
  const remaining = useCountdown(endsAt, relaxed ? ROUND_MS : frozenMs)

  const inputRef = useRef<HTMLInputElement>(null)
  const bannerRef = useRef<HTMLDivElement>(null)

  const index = history.length
  const question = mockRound[Math.min(index, TOTAL - 1)]
  const expired = !relaxed && remaining <= 0
  const score = history.reduce((sum, f) => sum + points(f), 0)

  useEffect(() => {
    if (expired) bannerRef.current?.focus()
    else inputRef.current?.focus()
  }, [index, expired])

  if (!meta.valid || !question) {
    return (
      <EmptyState
        title="Round not found"
        body="This round has expired or doesn't exist."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }

  const advance = (fb: FeedbackVM) => {
    setFeedback(fb)
    setValue('')
    if (index === TOTAL - 1) navigate(`/play/${roundId}/results`)
    else setHistory((h) => [...h, fb])
  }

  const lockIn = (e: FormEvent) => {
    e.preventDefault()
    if (!value.trim()) {
      setFeedback({ kind: 'empty' })
      return
    }
    advance(question.outcome)
  }

  const statuses: DotStatus[] = Array.from({ length: TOTAL }, (_, i) =>
    i < index ? (history[i]?.kind === 'hit' ? 'hit' : 'miss') : i === index ? 'current' : 'todo',
  )
  const unanswered = TOTAL - index

  return (
    <div className={styles.layout}>
      <p className="sr-only" role="status" aria-live="polite">
        {relaxed ? '' : milestone(remaining)}
      </p>

      <aside className={styles.rail}>
        <div className={styles.railTop}>
          <div className={styles.status}>
            <p className={styles.qn}>
              Question {index + 1} of {TOTAL}
            </p>
            <ProgressDots statuses={statuses} label={`Question ${index + 1} of ${TOTAL}`} />
            <p className={styles.score}>
              <span className={styles.scoreNum}>{score}</span> points
            </p>
          </div>
          {relaxed ? (
            <Chip tone="purple" className={styles.noClock}>
              No clock
            </Chip>
          ) : (
            <TimerRing remainingMs={remaining} totalMs={ROUND_MS} />
          )}
        </div>
        <ol className={styles.qlist} aria-hidden="true">
          {statuses.map((s, i) => {
            const f = history[i]
            return (
              <li key={i} className={s === 'current' ? styles.qNow : undefined}>
                <span>Q{i + 1}</span>
                <span className={f?.kind === 'hit' ? styles.qHit : styles.qDim}>
                  {f
                    ? f.kind === 'hit'
                      ? `+${f.rank}`
                      : f.kind === 'skipped'
                        ? 'Skipped'
                        : '0'
                    : ''}
                </span>
              </li>
            )
          })}
        </ol>
      </aside>

      <section className={styles.stage} aria-label="Current question">
        <h1 className={styles.prompt}>{question.prompt}</h1>

        {expired ? (
          <div className={styles.expired} ref={bannerRef} tabIndex={-1}>
            <h2 className={styles.expiredTitle}>Time's up.</h2>
            <p className={styles.expiredBody}>
              {value.trim()
                ? "Your last answer wasn't submitted."
                : `${unanswered} ${unanswered === 1 ? 'question' : 'questions'} unanswered.`}
            </p>
            <LinkButton to={`/play/${roundId}/results`} variant="gold" size="lg">
              See results
            </LinkButton>
          </div>
        ) : (
          <form className={styles.form} onSubmit={lockIn} noValidate>
            <AnswerFeedback feedback={feedback} />
            <AnswerInput
              value={value}
              onChange={setValue}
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
                onClick={() => advance({ kind: 'skipped' })}
              >
                Skip
              </Button>
              <Button type="submit" variant="gold" size="lg" aria-keyshortcuts="Enter">
                Lock in
              </Button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}

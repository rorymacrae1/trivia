import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type MouseEvent,
} from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { AnswerInput } from '../../components/AnswerInput'
import { Button, LinkButton } from '../../components/Button'
import { CategoryIcon, categoryColour } from '../../components/CategoryIcon'
import { Chip } from '../../components/Chip'
import { Loading } from '../../components/Loading'
import { cx } from '../../components/cx'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { LoadFailed } from '../../components/LoadFailed'
import { OfflinePanel } from '../../components/OfflinePanel'
import { countOnce } from '../../lib/usage'
import { ProgressDots, type DotStatus } from '../../components/ProgressDots'
import { TimerRing } from '../../components/TimerRing'
import {
  QUESTIONS_PER_ROUND,
  REST_MAX_MS,
  CLUE_RANK,
  EXTRA_TIME_MS,
  canSkip,
  canUseHelp,
  helpsFor,
  isWrong,
  missResets,
  pendingCount,
  remainingMs,
  retriesFor,
  retryOffered,
  roundDurationMs,
  roundScore,
  waitingToStart,
  type RoundAction,
} from '@t10/domain'
import type { RoundSession } from '../../hooks/rounds/types'
import { useEnter } from '../../hooks/useEnter'
import { useLastTicks } from '../../hooks/useLastTicks'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocked } from '../../hooks/useDocked'
import { useCountdown } from '../../hooks/useCountdown'
import { useOnline } from '../../hooks/useOnline'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { feedbackFor, type FeedbackVM } from '../../lib/feedback'
import { JUST_FINISHED } from '../../lib/justFinished'
import { parseRoundId } from '../../lib/roundId'
import { AnswerFeedback } from '../AnswerFeedback/AnswerFeedback'
import { AnswerReveal } from '../../components/AnswerReveal'
import type { AnswerRecord } from '@t10/domain'
import styles from './Gameplay.module.css'

const TOTAL = QUESTIONS_PER_ROUND
/** A second tap this soon after a suggestion or "Are you sure?" is a double tap: nobody has read it yet (ADR-0033). */
const DOUBLE_TAP_MS = 400
const isDoubleTap = (since: number) => performance.now() - since < DOUBLE_TAP_MS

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
  const online = useOnline()
  const loaded = useAsync(() => app.rounds.open(roundId), roundId)
  const data = loaded.data
  const meta = parseRoundId(data?.kind === 'playing' ? data.session.routeId : roundId)
  useDocumentTitle(`${meta.eyebrow || 'Round'} · Tengle`)

  if (loaded.error && !online) {
    return (
      <>
        <OfflinePanel />
        <LoadFailed onRetry={loaded.reload} />
      </>
    )
  }
  if (loaded.error) {
    return (
      <EmptyState
        title="Can't reach the game"
        body="Check your connection and try again. Your round is safe."
        action={<Button onClick={loaded.reload}>Try again</Button>}
      />
    )
  }
  if (data?.kind === 'invalid') {
    return (
      <EmptyState
        title="Round not found"
        body="This round has expired or doesn't exist."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }
  if (!data) return <Loading />
  if (data.kind === 'finished') return <Navigate to={data.resultsPath} replace />
  if (data.kind === 'none') return <Navigate to={data.introPath} replace />
  return <Round key={roundId} session={data.session} />
}

interface PendingReveal {
  previousScore: number
  questionIndex: number
  frozenRemaining: number | null
  /** Stays in the box while the answer is checked. */
  typed: string
}

function Round({ session }: { session: RoundSession }) {
  const app = useApp()
  const navigate = useNavigate()
  const status = useSyncExternalStore(
    useCallback((onChange: () => void) => session.subscribe(onChange), [session]),
    () => session.status(),
  )
  const { state, checking, offline, settled } = status
  useEffect(() => session.connect(), [session])
  const [notice, setNotice] = useState<FeedbackVM | null>(null)
  const [noticeSeq, setNoticeSeq] = useState(0)
  /** Said once a help is used, until the next action. */
  const [helpNote, setHelpNote] = useState('')
  /** Set from Lock in until the answer's reveal closes; `record` arrives with the server's feedback. */
  const [reveal, setReveal] = useState<(PendingReveal & { record: AnswerRecord | null }) | null>(
    null,
  )
  const revealingRef = useRef(false)
  const [confirming, setConfirming] = useState(false)
  /** Hard asks before it scores an answer that could cost points (ADR-0035): the question it is asking about. */
  const [askingAbout, setAskingAbout] = useState<number | null>(null)
  const askedAt = useRef(-Infinity)
  /** Text the player has already said yes to, then was offered or asked to improve (ADR-0033): not asked again. */
  const sureOf = useRef<{ question: number; text: string } | null>(null)
  const sureRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const selectOnRender = useRef(false)
  const suggestedAt = useRef(-Infinity)
  const bannerRef = useRef<HTMLDivElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  const clockRef = useRef<HTMLDivElement>(null)
  const docked = useDocked(clockRef, statusRef)

  const playing = state.phase === 'playing'
  const relaxed = state.config.timing === 'relaxed'
  const revealing = reveal !== null
  /** The clock starts once the questions are on screen (ADR-0052). Until then it shows the full time. */
  const waiting = playing && waitingToStart(state)
  const counted = useCountdown(playing && !waiting && !revealing && !checking ? state.endsAt : null)
  const remaining = waiting ? remainingMs(state, state.startedAt ?? 0) : counted
  useLastTicks(remaining)

  const act = useCallback(
    (action: Exclude<RoundAction, { type: 'SUBMIT' }>) => session.act(action),
    [session],
  )

  const clockStarted = useRef(false)
  useEffect(() => {
    if (!waiting || clockStarted.current) return
    clockStarted.current = true
    act({ type: 'CONTINUE', now: app.clock.now() })
  }, [waiting, act, app.clock])

  // A finished round goes to its results once they are stored, after any reveal. Time's up stays on screen.
  useEffect(() => {
    if (state.phase !== 'finished' || !settled || revealing) return
    if (state.endReason !== 'expired')
      navigate(session.resultsPath, { replace: true, state: JUST_FINISHED })
  }, [state.phase, state.endReason, settled, revealing, navigate, session.resultsPath])

  const expireIfDue = useCallback(() => {
    if (revealingRef.current) return
    act({ type: 'EXPIRE', now: app.clock.now() })
  }, [act, app.clock])

  useEffect(() => {
    if (!playing || revealing || checking || state.endsAt === null) return
    const id = window.setTimeout(expireIfDue, Math.max(0, state.endsAt - app.clock.now()))
    return () => window.clearTimeout(id)
  }, [playing, revealing, checking, state.endsAt, expireIfDue, app.clock])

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

  useEffect(() => {
    if (!selectOnRender.current) return
    selectOnRender.current = false
    // Backwards, so a long answer shows its beginning.
    inputRef.current?.setSelectionRange(0, inputRef.current.value.length, 'backward')
  }, [noticeSeq])

  const resets = missResets(state.config)
  const asking = playing && !revealing && askingAbout === state.current
  // Lock in has the focus, not Skip: Enter goes on with what the player started.
  useEffect(() => {
    if (!asking) return
    askedAt.current = performance.now()
    sureRef.current?.focus()
  }, [asking])

  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

  const lockIn = (e: FormEvent) => {
    e.preventDefault()
    if (revealingRef.current || checking || !playing) return
    if (isDoubleTap(suggestedAt.current)) return
    if (!state.draft.trim()) {
      setNotice({ kind: 'empty' })
      setNoticeSeq((n) => n + 1)
      return
    }
    const sure = sureOf.current
    const saidYes = sure?.question === state.current && sure.text === state.draft.trim()
    if (resets && score > 0 && !saidYes) {
      setNotice(null)
      setAskingAbout(state.current)
      return
    }
    submitDraft()
  }

  const submitDraft = () => {
    const now = app.clock.now()
    // A scored answer starts a rest: the clock stops during the reveal (ADR-0010 §3a).
    const pending: PendingReveal = {
      previousScore: roundScore(state),
      questionIndex: state.current,
      frozenRemaining: remainingMs(state, now),
      typed: state.draft,
    }
    revealingRef.current = true
    setNotice(null)
    setHelpNote('')
    setReveal({ ...pending, record: null })
    void session.submit(state.draft, now).then((outcome) => {
      if (outcome?.kind === 'scored') {
        setReveal({ ...pending, record: outcome.record })
        return
      }
      // Nothing was scored: a suggestion (ADR-0033), or the round ended first or moved on. Back to the round as it is.
      revealingRef.current = false
      setReveal(null)
      if (outcome) {
        suggestedAt.current = performance.now()
        const { suggestion } = outcome
        sureOf.current = {
          question: pending.questionIndex,
          text: suggestion.kind === 'near' ? suggestion.text : pending.typed.trim(),
        }
        setNotice(
          suggestion.kind === 'near'
            ? { kind: 'suggested', text: suggestion.text }
            : suggestion.kind === 'revealed'
              ? { kind: 'revealed', text: suggestion.text }
              : { kind: 'vague', input: pending.typed.trim() },
        )
        setNoticeSeq((n) => n + 1)
        // Selected, so typing replaces a suggestion the player didn't mean, or the answer already shown.
        if (suggestion.kind !== 'vague') selectOnRender.current = true
      }
      queueMicrotask(() => inputRef.current?.focus())
    })
  }

  const addTime = () => {
    act({ type: 'HELP', kind: 'time', now: app.clock.now() })
    setHelpNote(`${EXTRA_TIME_MS / 1000} seconds added.`)
    inputRef.current?.focus()
  }

  const revealAnswer = () => {
    act({ type: 'HELP', kind: 'reveal', now: app.clock.now() })
    setHelpNote('')
    inputRef.current?.focus()
  }

  const skip = () => {
    setNotice(null)
    setHelpNote('')
    act({ type: 'SKIP', now: app.clock.now() })
    inputRef.current?.focus()
  }

  const goBack = (target: number) => {
    setNotice(null)
    setHelpNote('')
    act({ type: 'GOTO', index: target, now: app.clock.now() })
    inputRef.current?.focus()
  }

  /** Answers "Are you sure?". A second Enter straight after the first is ignored; the stylesheet does it for taps. */
  const answerAsk = (e: MouseEvent, choice: () => void) => {
    const fromKeyboard = e.detail === 0
    if (fromKeyboard && isDoubleTap(askedAt.current)) return
    setAskingAbout(null)
    choice()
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
  const cardRef = useEnter<HTMLDivElement>(shown?.id)
  // The name is a nicety: until the list is in, or if it can't be fetched, the colour and icon stand alone.
  const categories = useAsync(() => app.views.categories(), 'categories').data
  const categoryLabel = categories?.find((c) => c.id === shown?.categoryId)?.label
  const shownNumber = Math.min(index + 1, TOTAL)
  const revisit = playing && (state.slots[index]?.skips ?? 0) > 0
  const mayUseSkip = canSkip(state)
  const lastOne = 'Last one: answer it or end the round.'

  const revealComplete = useCallback(() => {
    revealingRef.current = false
    setReveal(null)
    queueMicrotask(() => inputRef.current?.focus())
    // Ends the rest: the clock runs again, crediting at most REST_MAX_MS. A no-op once the round is over.
    act({ type: 'CONTINUE', now: app.clock.now() })
  }, [act, app.clock])

  /** Closes the reveal and decides nothing. */
  const closeReveal = useCallback(() => {
    revealingRef.current = false
    setReveal(null)
  }, [])

  const offered = retryOffered(state)
  /** Takes the second guess: the question opens again. */
  const guessAgain = useCallback(() => {
    revealingRef.current = false
    setReveal(null)
    act({ type: 'RETRY', now: app.clock.now() })
    setHelpNote('Second guess. This one is final.')
    queueMicrotask(() => inputRef.current?.focus())
  }, [act, app.clock])

  const helps = helpsFor(state.config)
  const retries = retriesFor(state.config)
  const canTime = canUseHelp(state, 'time')
  const canReveal = canUseHelp(state, 'reveal')
  const revealed = state.reveal?.position === index ? state.reveal : null
  // Only in a round that began before the reveal replaced it.
  const clue =
    state.help?.kind === 'clue' && state.help.position === index ? state.help.clue : undefined
  const helpLine = resets
    ? "A miss sets your score back to 0. Not sure? Skip. You don't have to answer them all."
    : helps.length === 0
      ? ''
      : retries === 'question'
        ? `Miss a question and you can guess again, once.${canTime ? ' Plus one help per round: extra time or a revealed answer.' : canReveal ? ' Plus one revealed answer per round.' : ''}`
        : state.help
          ? "You've used your second guess for this round."
          : 'Miss once and you can guess again. One second guess per round.'

  // The rest is capped: when it runs out the reveal closes and the clock restarts (ADR-0010 §3a).
  const pausedAt = state.pausedAt
  const revealShown = reveal?.record != null
  useEffect(() => {
    if (!revealShown || pausedAt === null) return
    // A second guess on offer is the player's choice (ADR-0020 §1): only the reveal closes, and the offer
    // stays below with the clock running again. Sending CONTINUE here would decline it for them.
    const end = offered ? closeReveal : revealComplete
    const id = window.setTimeout(end, Math.max(0, pausedAt + REST_MAX_MS - app.clock.now()))
    return () => window.clearTimeout(id)
  }, [revealShown, pausedAt, offered, closeReveal, revealComplete, app.clock])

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
          <div className={styles.status} ref={statusRef}>
            <p className={cx(styles.qn, styles.desktopOnly)}>
              Question {shownNumber} of {TOTAL}
            </p>
            <ProgressDots
              statuses={statuses}
              label={`Question ${shownNumber} of ${TOTAL}`}
              onSelect={playing ? goBack : undefined}
            />
            <p className={styles.score}>
              <span className={styles.scoreNum}>{reveal ? reveal.previousScore : score}</span>{' '}
              <span className={styles.points}>points</span>
            </p>
          </div>
          {relaxed ? (
            <Chip tone="purple" className={styles.noClock}>
              No clock
            </Chip>
          ) : (
            // Swallows taps, so one that lands on the timer can't press Lock in underneath it.
            <div
              className={cx(styles.clock, docked && revealing && styles.clockAway)}
              ref={clockRef}
              role="presentation"
              onMouseDown={keepFocus}
              data-docked={docked}
            >
              <TimerRing
                remainingMs={(reveal ? reveal.frozenRemaining : playing ? remaining : 0) ?? 0}
                totalMs={duration ?? 0}
              />
            </div>
          )}
        </div>
        {offline ? (
          <p className={styles.offline} role="status">
            <Chip tone="gold">Reconnecting…</Chip>
          </p>
        ) : null}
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
                    ) : rec.lost ? (
                      'Back to 0'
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
        <div
          className={styles.question}
          ref={cardRef}
          style={shown ? categoryColour(shown.categoryId) : undefined}
        >
          {shown ? (
            <>
              <span className={styles.watermark} aria-hidden="true">
                <CategoryIcon id={shown.categoryId} size={160} />
              </span>
              <p className={styles.category}>
                <CategoryIcon id={shown.categoryId} />
                {categoryLabel}
              </p>
            </>
          ) : null}
          <h1 className={styles.prompt}>{shown?.prompt}</h1>
          {shown ? <p className={styles.hint}>{shown.rankHint}</p> : null}
          {/* Here and not by the box, so it stays in view with the question on a phone. */}
          <p className={styles.revealed} role="status">
            {revealed?.answer ? (
              <>
                Revealed:{' '}
                <strong>
                  {revealed.answer.canonical} is #{revealed.answer.rank}
                </strong>
                . Now name another.
              </>
            ) : revealed ? (
              'Revealing an answer…'
            ) : null}
          </p>
          {shown?.explainer ? (
            // Keyed by question so it closes again when the question changes.
            <details
              key={shown.id}
              className={styles.moreInfo}
              onToggle={(e) => {
                if (e.currentTarget.open) countOnce({ event: 'more_info', detail: shown.id })
              }}
            >
              <summary>More info</summary>
              <p>{shown.explainer}</p>
            </details>
          ) : null}
        </div>

        {expired ? (
          <div className={styles.expired} ref={bannerRef} tabIndex={-1}>
            <h2 className={styles.expiredTitle}>Time's up.</h2>
            <p className={styles.expiredBody}>
              {draftSubmitted ? 'Your last answer was submitted. ' : ''}
              {left > 0 ? `${left} ${left === 1 ? 'question' : 'questions'} left.` : ''}
            </p>
            {settled ? (
              <LinkButton
                to={session.resultsPath}
                replace
                state={JUST_FINISHED}
                variant="gold"
                size="lg"
              >
                See results
              </LinkButton>
            ) : (
              <p className={styles.expiredBody} role="status">
                Saving your round…
              </p>
            )}
          </div>
        ) : reveal?.record ? (
          <AnswerReveal
            record={reveal.record}
            onComplete={revealComplete}
            onRetry={offered ? guessAgain : undefined}
            retryNote={
              retries === 'question' ? 'You get one more try at this question.' : undefined
            }
            lostPoints={
              resets && isWrong(reveal.record.result) ? (reveal.record.lost ?? 0) : undefined
            }
            lastOne={!playing}
            shown={revealed?.answer}
          />
        ) : checking && !reveal ? (
          <p className={styles.checking} role="status">
            <Chip tone="blue">Checking…</Chip>
          </p>
        ) : offered ? (
          // Back on the round with a miss still open (a reload): the same choice, without the reveal.
          <div className={styles.offer}>
            <p>
              Your last answer missed.{' '}
              {retries === 'question' ? 'Guess again?' : 'Use your second guess?'}
            </p>
            <div className={styles.actions}>
              <Button variant="secondary" size="lg" onClick={revealComplete}>
                Move on
              </Button>
              <Button variant="gold" size="lg" onClick={guessAgain}>
                Guess again
              </Button>
            </div>
          </div>
        ) : (
          <form className={styles.form} onSubmit={lockIn} noValidate>
            {/* The box stays while the answer is checked: taking it away would close a phone's keyboard. */}
            {reveal ? (
              <p className={cx(styles.checkingLine, styles.message)} role="status">
                <Chip tone="blue">Checking…</Chip>
              </p>
            ) : (
              <AnswerFeedback
                feedback={feedback}
                token={noticeSeq + index}
                urgent={notice !== null}
                className={notice ? styles.message : undefined}
              />
            )}
            <AnswerInput
              value={reveal ? reveal.typed : state.draft}
              suggested={!reveal && notice?.kind === 'suggested'}
              onChange={(text) => {
                if (revealingRef.current) return
                setNotice(null)
                act({ type: 'SET_DRAFT', text })
              }}
              describedBy="answer-help"
              inputRef={inputRef}
            />
            {/* On phones the rules are read out but not shown: the page before the round has just given them. */}
            <p className={cx(styles.helper, mayUseSkip && styles.desktopOnly)} id="answer-help">
              <span className={styles.desktopOnly}>
                {resets || helps.length > 0 ? '' : 'One guess per question. '}Position N scores N
                points. {mayUseSkip ? 'Skipped questions come back.' : ''}
              </span>
              {mayUseSkip ? '' : lastOne}
            </p>
            {helpLine ? (
              <p className={resets ? styles.danger : cx(styles.helper, styles.desktopOnly)}>
                {helpLine}
              </p>
            ) : null}
            {canTime || canReveal ? (
              <div className={styles.helps} role="group" aria-label="Use your help">
                {canTime ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onMouseDown={keepFocus}
                    onClick={addTime}
                    disabled={revealing}
                  >
                    Add {EXTRA_TIME_MS / 1000} seconds
                  </Button>
                ) : null}
                {canReveal ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onMouseDown={keepFocus}
                    onClick={revealAnswer}
                    disabled={revealing}
                  >
                    Reveal an answer
                  </Button>
                ) : null}
              </div>
            ) : null}
            <p className={styles.clue} role="status">
              {clue ? `Clue: the #${CLUE_RANK} answer starts with ${clue}.` : helpNote}
            </p>
            <div className={styles.actions}>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onMouseDown={keepFocus}
                onClick={skip}
                disabled={!mayUseSkip || revealing}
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
              disabled={revealing}
              onClick={() => (pending > 0 ? setConfirming(true) : endRound())}
            >
              End round
            </Button>
          </form>
        )}
      </section>

      {asking ? (
        <Dialog open onClose={() => setAskingAbout(null)} titleId="sure-title">
          <h2 id="sure-title" className={styles.endTitle}>
            Are you sure?
          </h2>
          <p className={styles.sureBody}>
            If <strong>{state.draft.trim()}</strong> is wrong, your score goes back to 0.
          </p>
          <p className={styles.endBody}>
            Not sure? {mayUseSkip ? 'Skip it' : 'End the round'} and keep your {score}{' '}
            {score === 1 ? 'point' : 'points'}. You don't have to answer every question.
          </p>
          <div className={styles.sureActions}>
            <Button
              variant="secondary"
              size="lg"
              onClick={(e) => answerAsk(e, mayUseSkip ? skip : endRound)}
            >
              {mayUseSkip ? 'Skip it' : 'End round'}
            </Button>
            <Button
              variant="gold"
              size="lg"
              ref={sureRef}
              onClick={(e) => answerAsk(e, submitDraft)}
            >
              I'm sure
            </Button>
          </div>
        </Dialog>
      ) : null}

      {playing ? (
        <Dialog open={confirming} onClose={() => setConfirming(false)} titleId="end-title">
          <h2 id="end-title" className={styles.endTitle}>
            End the round?
          </h2>
          <p className={styles.endBody}>
            {resets && score > 0
              ? `You keep your ${score} ${score === 1 ? 'point' : 'points'}. `
              : ''}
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

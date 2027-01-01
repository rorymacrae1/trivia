import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type { AnswerRecord } from '@t10/domain'
import { Bust } from './Bust'
import { Button } from './Button'
import { cx } from './cx'
import { Dialog } from './Dialog'
import { playCue } from '../lib/cues'
import { throwConfetti } from '../lib/confetti'
import { prefersInstantReveal } from '../lib/motion'
import { sharedTitleNote } from '../lib/feedback'
import styles from './AnswerReveal.module.css'

export type AnswerRevealPhase = 'submitted' | 'scanning' | 'landing' | 'locked'

const SUBMIT_MS = 500
/**
 * How long the answer takes to reach each position from the one above. Slow enough to follow every step, slower
 * still towards #10, then quicker again. The same for every answer: the pace must never give the result away.
 */
const STEP_MS = [0, 260, 260, 270, 290, 330, 390, 470, 580, 750, 300, 220, 220, 220, 220, 220]
/** The beat between stopping on a position and the answer locking in there. */
const SETTLE_MS = 350
/** How long the landing shows before the result covers the bottom of the screen. */
const LANDING_MS = 1000
const BEST_LANDING_MS = 1400
const TOP = 10
const RESERVE_FROM = 11
const OUTSIDE_SLOT = 16
const CONFETTI_PER_POINT = 8
const BEST_CONFETTI = 200

/** From Lock in until the answer reaches `rank`. */
export function arrivalMs(rank: number): number {
  return STEP_MS.slice(0, rank).reduce((sum, ms) => sum + ms, SUBMIT_MS)
}

interface Props {
  record: AnswerRecord
  onComplete: () => void
  /** Set when a miss can be guessed again (ADR-0020). Continue moves on. */
  onRetry?: () => void
  /** Said above "Guess again". */
  retryNote?: string
  /** Points a miss on Hard just took (ADR-0035). */
  lostPoints?: number
  /** No question left after this one. */
  lastOne?: boolean
  /** The answer revealed on this question, shown already filled in at its position (ADR-0055). */
  shown?: { rank: number; canonical: string }
}

export function AnswerReveal({
  record,
  onComplete,
  onRetry,
  retryNote,
  lostPoints,
  lastOne = false,
  shown,
}: Props) {
  const result = record.result
  const targetRank = result.kind === 'ranked' || result.kind === 'extra' ? result.rank : null
  // Fits more than one answer: worth nothing, but not wrong, so it mustn't be called missing from the list.
  const unclear = result.kind === 'ambiguous'
  const outside = result.kind === 'none' || unclear
  const scanTo = targetRank ?? OUTSIDE_SLOT
  const reserve = result.kind === 'extra'
  const [instant] = useState(() => typeof window !== 'undefined' && prefersInstantReveal())
  const [phase, setPhase] = useState<AnswerRevealPhase>(instant ? 'locked' : 'submitted')
  const [activeRank, setActiveRank] = useState(instant ? scanTo : 1)
  const completedRef = useRef(false)
  const timersRef = useRef<number[]>([])
  const revealRef = useRef<HTMLDivElement>(null)
  const confettiRef = useRef<HTMLCanvasElement>(null)
  const clearTimers = useCallback(() => {
    timersRef.current.forEach(window.clearTimeout)
    timersRef.current = []
  }, [])

  const complete = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    clearTimers()
    onComplete()
  }, [clearTimers, onComplete])

  useEffect(() => {
    if (instant) return undefined

    const schedule = (delay: number, run: () => void) => {
      timersRef.current.push(window.setTimeout(run, delay))
    }
    for (let rank = 1; rank <= scanTo; rank += 1) {
      schedule(arrivalMs(rank), () => {
        setPhase('scanning')
        setActiveRank(rank)
        playCue({ type: 'rung', rank })
      })
    }
    const landingAt = arrivalMs(scanTo) + SETTLE_MS
    schedule(landingAt, () => setPhase('landing'))
    schedule(landingAt + (scanTo === TOP ? BEST_LANDING_MS : LANDING_MS), () => setPhase('locked'))

    return clearTimers
  }, [clearTimers, instant, scanTo])

  // Ladder at the top, result at the bottom: the page moves once and then keeps still.
  useEffect(() => {
    if (instant) return
    revealRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [instant])

  const retry = () => {
    if (completedRef.current) return
    completedRef.current = true
    clearTimers()
    onRetry?.()
  }

  const skipReveal = () => {
    clearTimers()
    setActiveRank(scanTo)
    setPhase('locked')
  }

  const sharedNote = sharedTitleNote(result)
  const landed = phase === 'landing' || phase === 'locked'
  const inTop = activeRank <= TOP
  const best = targetRank === TOP
  const bust = lostPoints !== undefined && lostPoints > 0

  const scored = record.points > 0
  useEffect(() => {
    if (landed) playCue(scored ? { type: 'hit', best } : { type: 'miss' })
  }, [landed, scored, best])

  // Points earn confetti, more for a better answer. Skipping the reveal still gets it.
  useEffect(() => {
    if (instant || !landed || record.points === 0 || !confettiRef.current) return undefined
    return throwConfetti(
      confettiRef.current,
      best ? BEST_CONFETTI : record.points * CONFETTI_PER_POINT,
    )
  }, [instant, landed, best, record.points])

  return (
    <div className={styles.reveal} ref={revealRef} aria-label="Answer reveal">
      <canvas className={styles.confetti} ref={confettiRef} aria-hidden="true" />
      <div className={styles.toolbar}>
        <p className={styles.status} role="status" aria-live="polite">
          {phase === 'submitted' && 'Finding your position…'}
          {phase === 'scanning' && 'Checking the rankings…'}
          {landed &&
            (unclear
              ? 'More than one match'
              : outside
                ? 'Not in the Top 15'
                : reserve
                  ? `Just missed · #${targetRank}`
                  : 'Position locked')}
        </p>
        {phase !== 'locked' ? (
          <button type="button" className={styles.skip} onClick={skipReveal}>
            Skip reveal
          </button>
        ) : null}
        <span
          key={inTop ? activeRank : 'missed'}
          className={cx(styles.counter, !inTop && styles.counterLost)}
          aria-hidden="true"
        >
          {inTop ? activeRank : 0}
        </span>
      </div>

      {phase === 'locked' ? (
        <Dialog open onClose={complete} titleId="lock-title" className={styles.sheet}>
          <p className={styles.kicker}>
            {best
              ? 'Perfect ten!'
              : bust
                ? 'Bust!'
                : unclear
                  ? 'Be more specific'
                  : outside
                    ? 'Off the edge'
                    : targetRank === RESERVE_FROM
                      ? 'So close!'
                      : reserve
                        ? 'Just missed'
                        : 'On the list'}
          </p>
          <h2 id="lock-title" className={styles.lockTitle}>
            {outside ? (
              <>
                <strong>{record.input}</strong>{' '}
                {unclear ? 'fits more than one answer' : 'is not in the Top 15'}
              </>
            ) : (
              <>
                <strong>{record.input}</strong> was ranked #{targetRank} in the list
              </>
            )}
          </h2>
          {bust ? (
            <Bust points={lostPoints} still={instant} />
          ) : (
            <p className={styles.lockPoints}>
              {record.points} {record.points === 1 ? 'point' : 'points'}
            </p>
          )}
          {sharedNote ? <p className={styles.lockNote}>{sharedNote}</p> : null}
          {lostPoints !== undefined ? (
            <p className={styles.lockNote}>
              {bust
                ? `There ${lostPoints === 1 ? 'goes 1 point' : `go ${lostPoints} points`}, so you're back on 0. ${lastOne ? 'Brave guess, though.' : "You're still in it: the next answer scores as normal."}`
                : 'You had no points to lose.'}
            </p>
          ) : null}
          {onRetry ? (
            <>
              <p className={styles.lockNote}>{retryNote ?? 'Use your second guess on this one?'}</p>
              <Button variant="gold" size="lg" fullWidth onClick={retry}>
                Guess again
              </Button>
            </>
          ) : null}
          <Button
            variant={onRetry ? 'secondary' : 'gold'}
            size="lg"
            fullWidth
            className={onRetry ? styles.moveOn : undefined}
            onClick={complete}
          >
            {onRetry ? 'Move on' : 'Continue'}
          </Button>
        </Dialog>
      ) : null}

      <div className={styles.ladder}>
        <div
          className={cx(
            styles.tile,
            !inTop && styles.tilePast,
            landed && !outside && styles.tileLanded,
            landed && outside && styles.tileFalling,
          )}
          style={
            {
              '--rung': Math.min(activeRank, TOP),
              '--past': Math.max(0, activeRank - TOP),
              '--over': Number(!inTop),
            } as CSSProperties
          }
        >
          <span className="sr-only">Your answer</span>
          <strong>{record.input}</strong>
        </div>
        <ol className={styles.slots} aria-label="Ranking positions">
          {Array.from({ length: OUTSIDE_SLOT }, (_, i) => {
            const rank = i + 1
            const isOutsideSlot = rank === OUTSIDE_SLOT
            return (
              <li
                key={rank}
                className={cx(
                  rank <= TOP ? styles.rung : styles.reserve,
                  rank === RESERVE_FROM && styles.cliff,
                  isOutsideSlot && styles.outsideSlot,
                  // Every rung passed keeps some colour, until the answer goes over the edge.
                  rank <= TOP && inTop && rank < activeRank && styles.lit,
                  rank <= TOP && rank === activeRank && styles.here,
                  rank === activeRank && landed && !outside && styles.landed,
                  isOutsideSlot && rank === activeRank && styles.outsideHere,
                  rank > TOP && !isOutsideSlot && rank === activeRank && styles.reserveLit,
                  rank === shown?.rank && styles.filled,
                )}
                aria-label={
                  isOutsideSlot
                    ? 'Not in the list'
                    : rank === shown?.rank
                      ? `Position ${rank}: ${shown.canonical}, revealed`
                      : `Position ${rank}`
                }
              >
                <span aria-hidden="true">{isOutsideSlot ? 'Not in the list' : rank}</span>
                {/* Out of the way while the player's own answer is on this row. */}
                {rank === shown?.rank && rank !== activeRank ? (
                  <span className={styles.filledName} aria-hidden="true">
                    {shown.canonical}
                  </span>
                ) : null}
                {rank <= TOP ? <span aria-hidden="true">+{rank}</span> : null}
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

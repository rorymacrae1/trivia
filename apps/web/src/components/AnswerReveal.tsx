import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type { AnswerRecord } from '@t10/domain'
import { RankBadge } from './RankBadge'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { sharedTitleNote } from '../lib/feedback'
import styles from './AnswerReveal.module.css'

export type AnswerRevealPhase = 'submitted' | 'scanning' | 'landing' | 'locked'

const SUBMIT_MS = 150
const SCAN_STEP_MS = 300
const LANDING_MS = 700
const RESERVE_FROM = 11
const OUTSIDE_SLOT = 16

function prefersInstantReveal(): boolean {
  return navigator.webdriver || window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface Props {
  record: AnswerRecord
  onComplete: () => void
  /** Set when a miss can be guessed again (ADR-0020). Continue moves on. */
  onRetry?: () => void
  /** Points a Hard miss just wiped (ADR-0020). */
  lostPoints?: number
}

export function AnswerReveal({ record, onComplete, onRetry, lostPoints }: Props) {
  const result = record.result
  const targetRank = result.kind === 'ranked' || result.kind === 'extra' ? result.rank : null
  const outside = result.kind === 'none' || result.kind === 'ambiguous'
  const scanTo = targetRank ?? OUTSIDE_SLOT
  const reserve = result.kind === 'extra'
  const [instant] = useState(() => typeof window !== 'undefined' && prefersInstantReveal())
  const [phase, setPhase] = useState<AnswerRevealPhase>(instant ? 'locked' : 'submitted')
  const [activeRank, setActiveRank] = useState(instant ? scanTo : 1)
  const completedRef = useRef(false)
  const timersRef = useRef<number[]>([])
  const activeSlotRef = useRef<HTMLLIElement>(null)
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
      schedule(SUBMIT_MS + (rank - 1) * SCAN_STEP_MS, () => {
        setPhase('scanning')
        setActiveRank(rank)
      })
    }
    const landingAt = SUBMIT_MS + scanTo * SCAN_STEP_MS
    schedule(landingAt, () => setPhase('landing'))
    schedule(landingAt + LANDING_MS, () => setPhase('locked'))

    return clearTimers
  }, [clearTimers, instant, scanTo])

  useEffect(() => {
    if (instant) return
    activeSlotRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [activeRank, instant])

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

  return (
    <div className={styles.reveal} aria-label="Answer reveal">
      <div className={styles.toolbar}>
        <p className={styles.status} role="status" aria-live="polite">
          {phase === 'submitted' && 'Finding your position…'}
          {phase === 'scanning' && 'Checking the rankings…'}
          {landed &&
            (outside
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
      </div>

      {phase === 'locked' ? (
        <Dialog open onClose={complete} titleId="lock-title">
          <h2 id="lock-title" className={styles.lockTitle}>
            {outside ? (
              <>
                <strong>{record.input}</strong> is not in the Top 15
              </>
            ) : (
              <>
                <strong>{record.input}</strong> was ranked #{targetRank} in the list
              </>
            )}
          </h2>
          <p className={styles.lockPoints}>
            {record.points} {record.points === 1 ? 'point' : 'points'}
          </p>
          {sharedNote ? <p className={styles.lockNote}>{sharedNote}</p> : null}
          {lostPoints !== undefined ? (
            <p className={styles.lockNote}>
              {lostPoints > 0
                ? `That wipes your ${lostPoints} ${lostPoints === 1 ? 'point' : 'points'}. Round over.`
                : 'A miss on Hard ends the round.'}
            </p>
          ) : null}
          {onRetry ? (
            <>
              <p className={styles.lockNote}>Use your second guess on this one?</p>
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
            {onRetry ? 'Move on' : lostPoints !== undefined ? 'See results' : 'Continue'}
          </Button>
        </Dialog>
      ) : null}

      <div className={styles.scanStage}>
        <div
          className={`${styles.movingAnswer} ${landed ? styles.lockedAnswer : ''} ${landed && outside ? styles.missedAnswer : ''}`}
          style={
            {
              '--scan-index': activeRank - 1,
              // Dividers the marker has passed: before slot 11 and before slot 16.
              '--breaks': Number(activeRank >= RESERVE_FROM) + Number(activeRank >= OUTSIDE_SLOT),
            } as CSSProperties
          }
        >
          <span className={styles.answerLabel}>Your answer</span>
          <strong>{record.input}</strong>
        </div>
        <ol className={styles.slots} aria-label="Ranking positions">
          {Array.from({ length: OUTSIDE_SLOT }, (_, i) => {
            const rank = i + 1
            const isOutsideSlot = rank === OUTSIDE_SLOT
            const slotClass = [
              rank === activeRank ? styles.activeSlot : '',
              rank >= RESERVE_FROM && !isOutsideSlot ? styles.reserveSlot : '',
              rank === RESERVE_FROM ? styles.breakTop10 : '',
              isOutsideSlot ? styles.breakTop15 : '',
              isOutsideSlot ? styles.outsideSlot : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <li
                key={rank}
                ref={rank === activeRank ? activeSlotRef : undefined}
                className={slotClass}
                aria-label={isOutsideSlot ? 'Not in the list' : `Position ${rank}`}
              >
                {isOutsideSlot ? (
                  <span className={styles.outsideLabel}>Not in the list</span>
                ) : (
                  <>
                    <RankBadge rank={rank} highlight={landed && rank === activeRank} />
                    <span className={styles.hiddenAnswer} aria-hidden="true">
                      ••••••
                    </span>
                  </>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

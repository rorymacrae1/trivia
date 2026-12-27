import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { playCue } from '../lib/cues'
import { throwConfetti } from '../lib/confetti'
import { prefersInstantReveal } from '../lib/motion'
import { Button } from './Button'
import { cx } from './cx'
import { Dialog } from './Dialog'
import styles from './ScoringExample.module.css'

const TOP = 10
const JUST_MISSED = 11
/** The game follows an answer down to #15, then says it isn't on the list (AnswerReveal). */
const NOT_LISTED = 16
const ROWS = Array.from({ length: NOT_LISTED }, (_, i) => i + 1)

/**
 * The best-known answer, the best-scoring one, a near miss and a miss. Not a question from the bank, so watching
 * it gives nothing away; and API builds must not carry the bank's answers (scripts/check-api-bundle.mjs).
 * Order of the moonwalkers: rmg.co.uk/stories/space-astronomy/how-many-people-have-walked-on-moon.
 */
const PROMPT = 'Name one of the first 10 people to walk on the Moon.'
export const EXAMPLES = [
  {
    answer: 'Neil Armstrong',
    row: 1,
    points: '1 point',
    why: 'He was first, so he is #1. That scores the least.',
  },
  {
    answer: 'Charlie Duke',
    row: TOP,
    points: '10 points',
    why: 'He was 10th. #10 is the best answer you can give.',
  },
  {
    answer: 'Gene Cernan',
    row: JUST_MISSED,
    points: '0 points',
    why: 'So close! He was 11th, and only the Top 10 scores.',
  },
  {
    answer: 'Yuri Gagarin',
    row: NOT_LISTED,
    points: '0 points',
    why: 'He never went to the Moon, so he is not on the list.',
  },
] as const

/** Time to read the answer before it sets off. */
const READ_MS = 1000
/** From one row to the next. The stylesheet's slide is shorter, so it reaches each row. */
const ROW_MS = 150
/** Time to read what it scored. */
export const HOLD_MS = 3200
const CONFETTI = 120

/** How long example `i` plays before the next one starts. */
export const exampleMs = (i: number) => READ_MS + (EXAMPLES[i]?.row ?? 0) * ROW_MS + HOLD_MS

interface Frame {
  /** Which example is playing; past the last one, the summary. */
  step: number
  /** The row the answer has reached; 0 before it sets off. */
  row: number
  landed: boolean
}

/** Example `step` before it plays, or with `still` as it ends. Past the last one there is nothing to place. */
function frameAt(step: number, still: boolean): Frame {
  const target = EXAMPLES[step]?.row ?? 0
  return still && target > 0 ? { step, row: target, landed: true } : { step, row: 0, landed: false }
}

/**
 * One question answered four ways, to show that an answer further down the list is worth more. The board is cleared
 * for each, so it never looks as if one question takes several answers. Plays by itself; Next hurries it. With
 * reduced motion each answer is already in its place, and Next is the only way on.
 */
export function ScoringExample({ onClose }: { onClose: () => void }) {
  const [still] = useState(prefersInstantReveal)
  const [frame, setFrame] = useState(() => frameAt(0, still))
  const confetti = useRef<HTMLCanvasElement>(null)
  const main = useRef<HTMLButtonElement>(null)
  const { step, row, landed } = frame
  const example = EXAMPLES[step]

  const goTo = useCallback((next: number) => setFrame(frameAt(next, still)), [still])

  // The dialog would focus its first button, Skip.
  useEffect(() => main.current?.focus(), [])

  useEffect(() => {
    const target = EXAMPLES[step]?.row
    if (still || target === undefined) return
    const timers: number[] = []
    const at = (ms: number, run: () => void) => timers.push(window.setTimeout(run, ms))
    for (let r = 1; r <= target; r += 1) {
      at(READ_MS + r * ROW_MS, () => {
        setFrame({ step, row: r, landed: r === target })
        playCue({ type: 'rung', rank: r })
      })
    }
    at(exampleMs(step), () => goTo(step + 1))
    return () => timers.forEach(window.clearTimeout)
  }, [step, still, goTo])

  const scores = row <= TOP
  const best = row === TOP
  useEffect(() => {
    if (!landed) return undefined
    playCue(scores ? { type: 'hit', best } : { type: 'miss' })
    return best && confetti.current ? throwConfetti(confetti.current, CONFETTI) : undefined
  }, [landed, scores, best])

  return (
    <Dialog open onClose={onClose} titleId="example-title" className={styles.screen}>
      <canvas className={styles.confetti} ref={confetti} aria-hidden="true" />
      <div className={styles.layout}>
        <header className={styles.head}>
          <h2 id="example-title" className={styles.eyebrow}>
            How scoring works
          </h2>
          <p className={styles.question}>
            <span className={styles.tag}>Example</span>
            {PROMPT}
          </p>
        </header>

        <ol className={styles.ladder} aria-label="Example ranking">
          {ROWS.map((r) => {
            const here = r === row
            return (
              <li
                key={r}
                className={cx(
                  styles.row,
                  r === JUST_MISSED && styles.cliff,
                  r > TOP && styles.outside,
                  // The summary lights the whole Top 10: every place in it scores.
                  (here || (!example && r <= TOP)) && styles.lit,
                  r < row && !landed && styles.passed,
                  here && landed && styles.landed,
                )}
                style={r <= TOP ? ({ '--tone': `var(--rung-${r})` } as CSSProperties) : undefined}
              >
                <span>{r === NOT_LISTED ? 'Not listed' : `#${r}`}</span>
                <strong>{here && landed ? example?.answer : null}</strong>
                <span>{r <= TOP ? `+${r}` : '0'}</span>
              </li>
            )
          })}
          {example && row > 0 && !landed ? (
            <li
              key={step}
              className={cx(styles.moving, row > TOP && styles.movingPast)}
              aria-hidden="true"
              style={{ '--row': row, '--past': Math.max(0, row - TOP) } as CSSProperties}
            >
              {example.answer}
            </li>
          ) : null}
        </ol>

        <div className={styles.panel}>
          <div className={styles.verdict} role="status">
            {!example ? (
              <>
                <p className={styles.big}>Aim for #10</p>
                <p>The further down the Top 10, the more you score. Outside it scores 0.</p>
              </>
            ) : landed ? (
              <>
                <p className={cx(styles.big, !scores && styles.nothing)}>{example.points}</p>
                <p>{example.why}</p>
              </>
            ) : (
              <>
                <p className={styles.label}>
                  {step === 0 ? 'Say you answer' : 'Or, instead, you answer'}
                </p>
                <p className={styles.answer} key={step}>
                  {example.answer}
                </p>
              </>
            )}
          </div>
          <div className={styles.actions}>
            {example ? (
              <>
                <Button variant="ghost" onClick={onClose}>
                  Skip example
                </Button>
                <Button ref={main} variant="secondary" onClick={() => goTo(step + 1)}>
                  Next
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => goTo(0)}>
                  Watch again
                </Button>
                <Button ref={main} variant="gold" onClick={onClose}>
                  Got it
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}

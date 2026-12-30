import type { AnswerRecord } from '@t10/domain'
import { cx } from './cx'
import styles from './ScoreStacks.module.css'

const RUNGS = 10

function outcome({ points, lost, result }: AnswerRecord): string {
  if (points > 0) return `+${points}`
  if (lost) return 'Back to 0'
  // Never reached counts as skipped, as in the breakdown below (`roundBreakdown`).
  return result.kind === 'skipped' || result.kind === 'unanswered' ? 'Skip' : 'Miss'
}

interface Props {
  records: readonly AnswerRecord[]
  /** Points to show for each question, for the build-up; null before its turn. Left out, all of them. */
  shown?: readonly (number | null)[]
  /** A Hard round that a miss wiped (before ADR-0035): what was won shows, but dimmed. */
  wiped?: boolean
  className?: string | undefined
}

/** One column per question, as many lit steps as it won points, in the reveal ladder's colours. */
export function ScoreStacks({ records, shown, wiped = false, className }: Props) {
  const label = records.map((r, i) => `question ${i + 1} ${outcome(r)}`).join(', ')
  return (
    <div
      role="img"
      aria-label={`Points by question: ${label}`}
      className={cx(
        styles.stacks,
        wiped && styles.wiped,
        records.some((r) => r.lost) && styles.reset,
        className,
      )}
    >
      {records.map((r, i) => {
        const points = shown ? (shown[i] ?? null) : r.points
        const settled = points === r.points
        return (
          <div
            key={r.questionId}
            className={cx(styles.column, settled && !r.points && styles.none)}
          >
            <div className={styles.stack}>
              {Array.from({ length: RUNGS }, (_, n) => (
                <span key={n} className={cx(styles.step, n < (points ?? 0) && styles.lit)} />
              ))}
            </div>
            <span className={styles.label}>{settled ? outcome(r) : ''}</span>
          </div>
        )
      })}
    </div>
  )
}

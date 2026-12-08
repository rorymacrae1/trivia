import { Chip } from '../../components/Chip'
import type { FeedbackVM } from '../../lib/feedback'
import styles from './AnswerFeedback.module.css'

interface Text {
  chip: string
  detail?: string
  tone: 'gold' | 'blue' | 'red' | 'neutral' | 'purple'
}

export function feedbackText(f: FeedbackVM): Text {
  switch (f.kind) {
    case 'hit':
      return { chip: `#${f.rank} · +${f.rank}`, detail: `Matched: ${f.canonical}`, tone: 'gold' }
    case 'outside':
      return {
        chip: 'Just outside · 0',
        detail: `${f.canonical} is #${f.rank}. Only 1 to 10 score.`,
        tone: 'blue',
      }
    case 'miss':
      return { chip: 'Not in the Top 10 · 0', tone: 'red' }
    case 'ambiguous':
      return {
        chip: 'Be more specific · 0',
        detail: `More than one answer fits "${f.input}".`,
        tone: 'purple',
      }
    case 'empty':
      return { chip: 'Nothing entered', detail: 'Type an answer or skip.', tone: 'neutral' }
    case 'skipped':
      return { chip: 'Skipped · 0', tone: 'neutral' }
  }
}

function spoken(f: FeedbackVM | null): string {
  if (f?.kind === 'hit')
    return `Correct, number ${f.rank}, ${f.rank} ${f.rank === 1 ? 'point' : 'points'}.`
  return ''
}

/** Always rendered so the live region exists before the first announcement. Reserves its height to avoid layout shift. */
export function AnswerFeedback({
  feedback,
  token = 0,
}: {
  feedback: FeedbackVM | null
  /** Changes on every answer so repeated identical feedback is announced again. */
  token?: number
}) {
  const text = feedback ? feedbackText(feedback) : null
  return (
    <div className={styles.slot} role="status" aria-live="polite">
      {text ? (
        <div className={styles.item} key={`${token}-${feedback?.kind}-${text.chip}`}>
          <Chip tone={text.tone} className={styles.chip} aria-hidden={feedback?.kind === 'hit'}>
            {text.chip}
          </Chip>
          <span className="sr-only">{spoken(feedback)}</span>
          {text.detail ? <span className={styles.detail}>{text.detail}</span> : null}
        </div>
      ) : null}
    </div>
  )
}

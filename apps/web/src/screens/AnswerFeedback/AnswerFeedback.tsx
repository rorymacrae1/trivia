import { Chip } from '../../components/Chip'
import type { FeedbackVM } from '../../lib/feedback'
import styles from './AnswerFeedback.module.css'

interface Text {
  chip: string
  detail?: string
  tone: 'gold' | 'blue' | 'red' | 'neutral' | 'purple'
}

export function feedbackText(f: FeedbackVM): Text {
  const t = baseText(f)
  return f.q === undefined || f.kind === 'skipped' ? t : { ...t, chip: `Q${f.q} · ${t.chip}` }
}

const lostText = (lost: number | undefined) => (lost ? `−${lost}` : '0')

function baseText(f: FeedbackVM): Text {
  switch (f.kind) {
    case 'hit':
      return {
        chip: `#${f.rank} · +${f.rank}`,
        detail: f.note ?? `Matched: ${f.canonical}`,
        tone: 'gold',
      }
    case 'outside':
      return {
        chip: `Just outside · ${lostText(f.lost)}`,
        detail: `${f.canonical} is #${f.rank}. Only 1 to 10 score.`,
        tone: 'blue',
      }
    case 'miss':
      return { chip: `Not in the Top 10 · ${lostText(f.lost)}`, tone: 'red' }
    case 'ambiguous':
      return {
        chip: 'Be more specific · 0',
        detail: `More than one answer fits "${f.input}".`,
        tone: 'purple',
      }
    case 'suggested':
      return {
        chip: 'Did you mean?',
        detail: `${f.text}. Lock in again to use it, or type something else.`,
        tone: 'gold',
      }
    case 'vague':
      return {
        chip: 'Be more specific',
        detail: `"${f.input}" could be more than one answer. Add another word.`,
        tone: 'purple',
      }
    case 'empty':
      return { chip: 'Nothing entered', detail: 'Type an answer or skip.', tone: 'neutral' }
    case 'skipped':
      return {
        chip: f.q === undefined ? 'Skipped · 0' : `Q${f.q} skipped`,
        detail: f.q === undefined ? undefined : 'Come back to it.',
        tone: 'neutral',
      }
  }
}

function spoken(f: FeedbackVM | null): string {
  if (f?.kind === 'hit')
    return `${f.q === undefined ? '' : `Question ${f.q}. `}Correct, number ${f.rank}, ${f.rank} ${f.rank === 1 ? 'point' : 'points'}.`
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

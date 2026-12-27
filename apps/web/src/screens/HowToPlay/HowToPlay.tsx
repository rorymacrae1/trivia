import { LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { DAILY_TOTAL_MS, durationFor } from '@t10/domain'
import { formatDuration } from '../../lib/format'
import styles from './HowToPlay.module.css'

const t = (d: 'easy' | 'medium' | 'hard') => formatDuration(durationFor(d))

const steps = [
  ['Read the prompt.', 'Each question asks for an item from a ranked Top 10.'],
  ['Type one answer.', 'You get one guess per question, unless your level gives you a second.'],
  [
    'Position is points.',
    'An answer at #7 scores 7. #1 scores 1. Anything outside the Top 10 scores 0.',
  ],
  [
    'Beat one clock.',
    t('easy') === t('medium') && t('medium') === t('hard')
      ? `${t('easy')} for all six questions, at every level. It doesn't pause.`
      : `Easy ${t('easy')}, Medium ${t('medium')}, Hard ${t('hard')} for all six questions. It doesn't pause.`,
  ],
  [
    'Pick your level.',
    'Easy lets you guess again once on every question, and gives one help per round. Medium gives one second guess per round. On Hard, a miss sets your score back to 0, so skip when you are not sure.',
  ],
  [
    'Skip and come back.',
    'Skipped questions return while time remains. You do not have to answer them all. Answers are final.',
  ],
] as const

export function HowToPlay() {
  useDocumentTitle('How to play · Tengle')
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>How to play</h1>

      <ol className={styles.steps}>
        {steps.map(([head, body], i) => (
          <li key={head} className={styles.step}>
            <span className={styles.num} aria-hidden="true">
              {i + 1}
            </span>
            <div>
              <h2 className={styles.stepHead}>{head}</h2>
              <p className={styles.stepBody}>{body}</p>
            </div>
          </li>
        ))}
      </ol>

      <aside className={styles.side}>
        <Card tone="gold" className={styles.callout}>
          <p className={styles.max}>Max score: 60 per round.</p>
          <p className={styles.body}>
            A Daily has three rounds and {formatDuration(DAILY_TOTAL_MS)} on the clock.
          </p>
        </Card>
        <section>
          <h2 className={styles.h2}>Typing answers</h2>
          <p className={styles.body}>
            Spelling slips, capitals and accents are fine. Short names must be exact.
          </p>
        </section>
        <section>
          <h2 className={styles.h2}>Daily and Play more</h2>
          <p className={styles.body}>
            Daily gives everyone the same three rounds, once. Missed one? Play the last 3 days for
            practice. Unlimited lets you pick and replay.
          </p>
        </section>
        <LinkButton to="/daily" size="lg">
          Play today's Daily
        </LinkButton>
      </aside>
    </div>
  )
}

import { useState } from 'react'
import { Link } from 'react-router'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { ScoringExample } from '../../components/ScoringExample'
import { useAccount } from '../../hooks/useAccount'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { DAILY_TOTAL_MS, durationFor } from '@t10/domain'
import { formatDuration } from '../../lib/format'
import styles from './HowToPlay.module.css'

const t = (d: 'easy' | 'medium' | 'hard') => formatDuration(durationFor(d))

const POSITION = 'Position is points.'

const steps = [
  ['Read the prompt.', 'Each question asks for an item from a ranked Top 10.'],
  ['Type one answer.', 'You get one guess per question, unless your level gives you a second.'],
  [
    POSITION,
    'The further down the Top 10, the more points: #1 scores 1, #10 scores 10. Anything outside scores 0.',
  ],
  [
    'Beat one clock.',
    t('easy') === t('medium') && t('medium') === t('hard')
      ? `${t('easy')} for all six questions, at every level. It doesn't pause.`
      : `Easy ${t('easy')}, Medium ${t('medium')}, Hard ${t('hard')} for all six questions. It doesn't pause.`,
  ],
  [
    'Pick your level.',
    'Easy gives a second guess on every question, and one help per round: 30 more seconds or a reveal. Medium gives one second guess and one reveal per round. Hard gives no help, and a miss sets your score back to 0, so skip when you are not sure. A reveal shows you one answer from the top 5. It does not score, so name another.',
  ],
  [
    'Skip and come back.',
    'Skipped questions return while time remains. You do not have to answer them all. Answers are final.',
  ],
] as const

export function HowToPlay() {
  useDocumentTitle('How to play · Tengle')
  const { features } = useAccount()
  const [example, setExample] = useState(false)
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
              {head === POSITION ? (
                <Button
                  variant="secondary"
                  className={styles.example}
                  onClick={() => setExample(true)}
                >
                  Watch an example
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ol>

      {example ? <ScoringExample onClose={() => setExample(false)} /> : null}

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
          <p className={styles.body}>
            Play a Daily each day to keep a streak. Miss one day and it carries on, up to once in
            any seven days.
          </p>
          {features?.achievements ? (
            <p className={styles.body}>
              <Link to="/achievements">Achievements</Link> mark things you've done, like finding a
              #10 answer. They never change your score.
            </p>
          ) : null}
        </section>
        <LinkButton to="/daily" size="lg" needsConnection>
          Play today's Daily
        </LinkButton>
      </aside>
    </div>
  )
}

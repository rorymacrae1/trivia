import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { OPERATOR } from '../../app/operator'
import { DATA_SOURCE, type DataSource } from '../../data/source'
import { useAccount } from '../../hooks/useAccount'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import styles from './Faqs.module.css'

interface Faq {
  question: string
  answer: ReactNode
  /** About accounts, reminders or reporting, which a build without a server doesn't have. */
  server?: boolean
  /** Only while achievements are on (ADR-0045). */
  achievements?: boolean
}

const email = <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>

const FAQS: Faq[] = [
  {
    question: 'How does scoring work?',
    answer: (
      <>
        Your points are your answer's place in the Top 10. #1 scores 1 point and #10 scores 10, so
        the less obvious answers are worth more. Anything outside the Top 10 scores 0.{' '}
        <Link to="/how-to-play">See how to play</Link>.
      </>
    ),
  },
  {
    question: 'What happens if I get one wrong?',
    answer:
      'On Easy, you can guess again once on every question. On Medium, you get one second guess per round. On Hard, a miss sets your score back to 0, but the round goes on and you can win more points. Skipping never costs points.',
  },
  {
    question: 'What does “Reveal an answer” do?',
    answer:
      'It shows you one answer from the top 5 and its place, to give you an idea of what’s on the list. That answer doesn’t score, so name a different one. Medium has one reveal per round. On Easy you can choose it instead of 30 more seconds. Hard has none. In a Daily, everyone gets the same one.',
  },
  {
    question: 'How do I keep my streak?',
    answer:
      'Finish at least one level of the Daily each day. Easy, Medium and Hard all count. Unlimited rounds and catching up on a missed Daily don’t. If you miss one day, your streak carries on, up to once in any seven days. Missing two days in a row ends it.',
  },
  {
    question: 'What are achievements?',
    achievements: true,
    answer: (
      <>
        They mark things you've done in Tengle, like finding a #10 answer. Medals keep counting,
        from Bronze up to Diamond. Neither affects your score or your league, and you can't lose
        one. <Link to="/achievements">See yours</Link>.
      </>
    ),
  },
  {
    question: 'When do new Daily questions come out?',
    answer:
      'At midnight UK time. Everyone gets the same questions, and you can play each level once.',
  },
  {
    question: 'How do I get reminders on my iPhone or iPad?',
    server: true,
    answer: (
      <>
        Add Tengle to your Home Screen first: tap Share, then Add to Home Screen. Open it from there
        and turn the reminder on in <Link to="/settings">Settings</Link>. The Home Screen app
        doesn't share your progress with Safari, so sign in to both to keep your streak.
      </>
    ),
  },
  {
    question: 'How do I play on another device?',
    server: true,
    answer: (
      <>
        Sign in, in <Link to="/settings">Settings</Link>, then sign in the same way on the other
        device. If you play as a guest, your rounds and streak stay in one browser.
      </>
    ),
  },
  {
    question: 'An answer looks wrong. What can I do?',
    server: true,
    answer: (
      <>
        After the round, open the question in your results and tap Report a mistake. To tell us
        more, email {email}.
      </>
    ),
  },
  {
    question: 'Something in the app is broken. How do I tell you?',
    server: true,
    answer: (
      <>
        <Link to="/report">Report a problem</Link>. There's a link at the bottom of every page and
        in Settings.
      </>
    ),
  },
]

/** Short answers to what players ask most. Keep them in step with the rules on How to play. */
export function Faqs({ source = DATA_SOURCE }: { source?: DataSource }) {
  useDocumentTitle('Common questions · Tengle')
  const { features } = useAccount()
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Common questions</h1>
      <div className={styles.list}>
        {FAQS.filter(
          (f) => (!f.server || source === 'api') && (!f.achievements || features?.achievements),
        ).map((f) => (
          <details key={f.question} className={styles.item}>
            <summary className={styles.question}>{f.question}</summary>
            <p className={styles.answer}>{f.answer}</p>
          </details>
        ))}
      </div>
      <p className={styles.more}>Something else? Email {email}.</p>
    </div>
  )
}

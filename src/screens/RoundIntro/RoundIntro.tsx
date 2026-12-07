import { useSearchParams, useParams, Link } from 'react-router'
import { LinkButton } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { parseRoundId } from '../../mocks'
import styles from './RoundIntro.module.css'

const rules = [
  { figure: '6', text: '6 questions.' },
  { figure: '60', text: 'One 60-second clock for the whole round.' },
  { figure: '#7', text: 'Position in the Top 10 is your points.' },
]

export function RoundIntro() {
  const { roundId = '' } = useParams()
  const [params] = useSearchParams()
  const meta = parseRoundId(roundId)
  const relaxed = params.get('relaxed') === '1'
  const resumed = params.get('state') === 'resume'
  useDocumentTitle(
    meta.valid ? `${meta.eyebrow} · Top 10 Trivia` : 'Round not found · Top 10 Trivia',
  )

  if (!meta.valid) {
    return (
      <EmptyState
        title="Round not found"
        body="This round has expired or doesn't exist."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }

  if (params.get('state') === 'played') {
    return (
      <EmptyState
        title="Done for today"
        body="You've played this round. Your score was 41 / 60."
        action={<LinkButton to="/daily/2026-12-07/summary">View summary</LinkButton>}
      />
    )
  }

  const startTo = `/play/${roundId}${relaxed ? '?relaxed=1' : ''}`

  return (
    <div className={styles.page}>
      <div className={styles.lead}>
        <p className={styles.eyebrow}>{meta.eyebrow}</p>
        <h1 className={styles.title}>Ready?</h1>
        {resumed ? <p className={styles.resume}>You left mid-round. 00:37 remain.</p> : null}
        <p className={styles.note}>
          {relaxed
            ? 'Relaxed round: there is no clock.'
            : "The clock starts when you press Start. It doesn't pause."}
        </p>
        <div className={styles.actions}>
          <LinkButton to={startTo} size="lg" variant="gold">
            {resumed ? 'Resume round' : 'Start round'}
          </LinkButton>
          <Link to="/how-to-play" className={styles.help}>
            How to play
          </Link>
        </div>
      </div>

      <ul className={styles.rules} aria-label="Rules">
        {rules.map((r) => (
          <li key={r.figure} className={styles.rule}>
            <span className={styles.figure} aria-hidden="true">
              {r.figure}
            </span>
            <span className={styles.ruleText}>{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

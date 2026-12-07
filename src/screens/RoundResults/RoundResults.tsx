import { useParams } from 'react-router'
import { LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { RankBadge } from '../../components/RankBadge'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { difficultyLabel, mockRound, mockRoundScore, parseRoundId } from '../../mocks'
import styles from './RoundResults.module.css'

function headline(score: number): string {
  if (score === 0) return 'A clean sheet. Next round is yours.'
  if (score < 20) return 'Room to climb.'
  if (score < 40) return 'Solid round.'
  if (score < 55) return 'Sharp.'
  return 'Near perfect.'
}

export function RoundResults() {
  const { roundId = '' } = useParams()
  const meta = parseRoundId(roundId)
  useDocumentTitle('Round results · Top 10 Trivia')

  if (!meta.valid) {
    return (
      <EmptyState
        title="Round not found"
        body="This round has expired or doesn't exist."
        action={<LinkButton to="/">Go home</LinkButton>}
      />
    )
  }

  return (
    <div className={styles.page}>
      <header className={styles.summary}>
        <p className={styles.eyebrow}>{meta.eyebrow}</p>
        <h1 className={styles.score}>{mockRoundScore} / 60</h1>
        <p className={styles.sub}>{headline(mockRoundScore)}</p>
        <div className={styles.actions}>
          {meta.mode === 'daily' ? (
            meta.nextDifficulty ? (
              <LinkButton
                to={`/play/daily-${meta.nextDifficulty}/intro`}
                size="lg"
                variant="primary"
              >
                Next round: {difficultyLabel(meta.nextDifficulty)}
              </LinkButton>
            ) : (
              <LinkButton to="/daily/2026-12-07/summary" size="lg">
                See Daily summary
              </LinkButton>
            )
          ) : (
            <>
              <LinkButton to={`/play/${roundId}/intro`} size="lg">
                Play again
              </LinkButton>
              <LinkButton to="/unlimited" size="lg" variant="secondary">
                Change categories
              </LinkButton>
            </>
          )}
        </div>
      </header>

      <ol className={styles.rows}>
        {mockRound.map((q) => {
          const hit = q.outcome.kind === 'hit'
          return (
            <li key={q.number}>
              <Card as="details" className={styles.row} open={q.number === 1 || undefined}>
                <summary className={styles.rowHead}>
                  <span className={styles.rowTitle}>
                    Q{q.number} · {q.prompt}
                  </span>
                  <span className={hit ? styles.hit : styles.miss}>
                    {q.outcome.kind === 'hit' ? `+${q.points}` : 'Missed'}
                  </span>
                </summary>
                <div className={styles.rowBody}>
                  <p>
                    <span className={styles.label}>Your answer:</span> {q.input ?? 'No answer'}
                  </p>
                  <p>
                    <span className={styles.label}>Result:</span>{' '}
                    {q.outcome.kind === 'hit' ? `#${q.outcome.rank}, +${q.points}` : 'Missed'}
                  </p>
                  <h2 className={styles.reveal}>The Top 10</h2>
                  <ol className={styles.top10}>
                    {q.top10.map((a) => {
                      const mine = q.outcome.kind === 'hit' && q.outcome.rank === a.rank
                      return (
                        <li key={a.rank} className={mine ? styles.mine : undefined}>
                          <RankBadge rank={a.rank} highlight={mine} />
                          <span className={styles.name}>{a.canonical}</span>
                          <span className={styles.value}>{a.value}</span>
                        </li>
                      )
                    })}
                  </ol>
                  <h3 className={styles.reveal}>Worth knowing</h3>
                  <p className={styles.explain}>{q.explanation}</p>
                </div>
              </Card>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

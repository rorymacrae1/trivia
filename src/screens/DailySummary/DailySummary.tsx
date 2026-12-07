import { useState } from 'react'
import { useParams } from 'react-router'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { NextDaily } from '../../components/NextDaily'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { DIFFICULTIES } from '../../data/categories'
import { formatDate } from '../../lib/format'
import { dailyPatterns, dailyScores, difficultyLabel } from '../../mocks'
import styles from './DailySummary.module.css'

const STREAK = 5
const BEST = 9

export function DailySummary() {
  const { date = '' } = useParams()
  useDocumentTitle('Daily summary · Top 10 Trivia')
  const [status, setStatus] = useState('')

  const total = DIFFICULTIES.reduce((sum, d) => sum + dailyScores[d], 0)
  const shareText = [
    `Top 10 Trivia · Daily · ${formatDate(date)}`,
    `Total ${total} / 180 · ${STREAK}-day streak`,
    '',
    ...DIFFICULTIES.map(
      (d) =>
        `${difficultyLabel(d).padEnd(8)}${String(dailyScores[d]).padStart(2)} / 60   ${dailyPatterns[
          d
        ]
          .map((hit) => (hit ? '▮' : '▯'))
          .join('')}`,
    ),
    '',
    window.location.origin,
  ].join('\n')

  const share = async () => {
    try {
      await navigator.clipboard.writeText(shareText)
      setStatus('Copied to clipboard.')
    } catch {
      setStatus("Couldn't share. Select the text below and copy it.")
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Daily · {formatDate(date)}</h1>
        <p className={styles.total}>{total} / 180</p>
        <p className={styles.streak}>
          {STREAK}-day streak <span aria-hidden="true">·</span> Best: {BEST} days
        </p>
      </header>

      <ol className={styles.rounds}>
        {DIFFICULTIES.map((d) => (
          <li key={d}>
            <Card className={styles.round}>
              <span className={styles.name}>{difficultyLabel(d)}</span>
              <span className={styles.pts}>{dailyScores[d]} / 60</span>
              <span
                className={styles.pattern}
                role="img"
                aria-label={`${dailyPatterns[d].filter(Boolean).length} of 6 questions scored`}
              >
                {dailyPatterns[d].map((hit, i) => (
                  <span key={i} className={hit ? styles.on : styles.off} />
                ))}
              </span>
              <span className={styles.bar} aria-hidden="true">
                <span style={{ width: `${(dailyScores[d] / 60) * 100}%` }} />
              </span>
            </Card>
          </li>
        ))}
      </ol>

      <div className={styles.side}>
        <Card tone="gold" className={styles.share}>
          <pre className={styles.shareText} aria-label="Share text preview">
            {shareText}
          </pre>
        </Card>
        <div className={styles.actions}>
          <Button size="lg" variant="gold" onClick={share}>
            Share result
          </Button>
          <LinkButton to="/stats" size="lg" variant="secondary">
            View stats
          </LinkButton>
        </div>
        <p className={styles.status} role="status">
          {status}
        </p>
        <NextDaily className={styles.reset} />
      </div>
    </div>
  )
}

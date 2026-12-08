import { useState } from 'react'
import { useParams } from 'react-router'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { NextDaily } from '../../components/NextDaily'
import { DIFFICULTIES } from '../../data/categories'
import { computeDailyStats, DAILY_TOTAL_MS, durationFor, isDateKey } from '../../domain'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatDate, formatDuration } from '../../lib/format'
import { difficultyLabel } from '../../lib/roundId'
import styles from './DailySummary.module.css'

export function DailySummary() {
  const { date = '' } = useParams()
  const app = useApp()
  useDocumentTitle('Daily summary · Top 10 Trivia')
  const [status, setStatus] = useState('')
  const data = useAsync(async () => {
    if (!isDateKey(date)) return null
    const done = await app.progress.getDaily(date)
    const all = await app.progress.getAllDaily()
    const played = Object.keys(all).filter((k) => DIFFICULTIES.some((d) => all[k]?.[d]))
    return { done, daily: computeDailyStats(played, date) }
  }, date).data

  if (data === undefined) return null
  const rounds = data ? DIFFICULTIES.map((d) => data.done[d]) : []
  if (!data || rounds.some((r) => !r)) {
    return (
      <EmptyState
        title="No summary yet"
        body="Finish all three Daily rounds to see the summary."
        action={<LinkButton to="/daily">Back to Daily</LinkButton>}
      />
    )
  }

  const results = DIFFICULTIES.map((d) => ({
    d,
    score: data.done[d]?.score ?? 0,
    pattern: (data.done[d]?.records ?? []).map((r) => r.points > 0),
  }))
  const total = results.reduce((sum, r) => sum + r.score, 0)
  const { currentStreak: streak, longestStreak: best } = data.daily
  const shareText = [
    `Top 10 Trivia · Daily · ${formatDate(date)}`,
    `Total ${total} / 180 · ${formatDuration(DAILY_TOTAL_MS)} · ${streak}-day streak`,
    '',
    ...results.map(
      (r) =>
        `${difficultyLabel(r.d).padEnd(8)}${String(r.score).padStart(2)} / 60   ${r.pattern
          .map((hit) => (hit ? '▮' : '▯'))
          .join('')}`,
    ),
    '',
    window.location.origin,
  ].join('\n')

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: shareText })
        setStatus('Shared.')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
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
          {formatDuration(DAILY_TOTAL_MS)} on the clock <span aria-hidden="true">·</span> {streak}
          -day streak <span aria-hidden="true">·</span> Best: {best} {best === 1 ? 'day' : 'days'}
        </p>
      </header>

      <ol className={styles.rounds}>
        {results.map((r) => (
          <li key={r.d}>
            <Card className={styles.round}>
              <span className={styles.name}>
                {difficultyLabel(r.d)}{' '}
                <span className={styles.time}>{formatDuration(durationFor(r.d))}</span>
              </span>
              <span className={styles.pts}>{r.score} / 60</span>
              <span
                className={styles.pattern}
                role="img"
                aria-label={`${r.pattern.filter(Boolean).length} of 6 questions scored`}
              >
                {r.pattern.map((hit, i) => (
                  <span key={i} className={hit ? styles.on : styles.off} />
                ))}
              </span>
              <span className={styles.bar} aria-hidden="true">
                <span style={{ width: `${(r.score / 60) * 100}%` }} />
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

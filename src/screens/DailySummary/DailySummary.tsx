import { useParams } from 'react-router'
import { LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { NextDaily } from '../../components/NextDaily'
import { ShareAction } from '../../components/ShareAction'
import { DIFFICULTIES } from '../../data/categories'
import {
  buildShareText,
  computeDailyStats,
  DAILY_MAX_SCORE,
  DAILY_TOTAL_MS,
  durationFor,
  isDateKey,
  summarizeDaily,
} from '../../domain'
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
  const data = useAsync(async () => {
    if (!isDateKey(date)) return null
    const done = await app.progress.getDaily(date)
    const all = await app.progress.getAllDaily()
    const played = Object.keys(all).filter((k) => DIFFICULTIES.some((d) => all[k]?.[d]))
    return { done, daily: computeDailyStats(played, date) }
  }, date).data

  if (data === undefined) return null
  const daily = data ? summarizeDaily(data.done) : null
  if (!data || !daily || daily.played === 0) {
    return (
      <EmptyState
        title="No summary yet"
        body="Play a Daily round to see the summary."
        action={<LinkButton to="/daily">Back to Daily</LinkButton>}
      />
    )
  }

  const { total, played } = daily
  const { currentStreak: streak, longestStreak: best } = data.daily
  const shareText = buildShareText({
    kind: 'daily-summary',
    dateKey: date,
    daily,
    streak,
    url: window.location.origin,
  })

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Daily · {formatDate(date)}</h1>
        <p className={styles.totalRow}>
          <span className={styles.total}>
            {total} / {DAILY_MAX_SCORE}
          </span>
          <span className={styles.played}>
            {' '}
            · {played} of {DIFFICULTIES.length} played
          </span>
        </p>
        <p className={styles.streak}>
          {formatDuration(DAILY_TOTAL_MS)} on the clock <span aria-hidden="true">·</span> {streak}
          -day streak <span aria-hidden="true">·</span> Best: {best} {best === 1 ? 'day' : 'days'}
        </p>
      </header>

      <ol className={styles.rounds}>
        {daily.rounds.map(({ difficulty: d, result }) => (
          <li key={d}>
            <Card className={styles.round}>
              <span className={styles.name}>
                {difficultyLabel(d)}{' '}
                <span className={styles.time}>{formatDuration(durationFor(d))}</span>
              </span>
              {result ? (
                <>
                  <span className={styles.pts}>{result.score} / 60</span>
                  <span
                    className={styles.pattern}
                    role="img"
                    aria-label={`${result.records.filter((r) => r.points > 0).length} of 6 questions scored`}
                  >
                    {result.records.map((r, i) => (
                      <span key={i} className={r.points > 0 ? styles.on : styles.off} />
                    ))}
                  </span>
                  <span className={styles.bar} aria-hidden="true">
                    <span style={{ width: `${(result.score / 60) * 100}%` }} />
                  </span>
                </>
              ) : (
                <span className={`${styles.pts} ${styles.unplayed}`}>Not played</span>
              )}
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
          <ShareAction text={shareText} title="Top 10 Trivia Daily" />
          <LinkButton to="/stats" size="lg" variant="secondary">
            View stats
          </LinkButton>
        </div>
        <NextDaily className={styles.reset} />
      </div>
    </div>
  )
}

import { Link } from 'react-router'
import { Card } from '../../components/Card'
import { DailyScores } from '../../components/DailyScores'
import { LinkButton } from '../../components/Button'
import { ProgressDots, type DotStatus } from '../../components/ProgressDots'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { DIFFICULTIES } from '../../data/categories'
import { computeDailyStats, durationFor, formatDailyTotal, summarizeDaily } from '../../domain'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useStorageTick, useToday } from '../../hooks/useToday'
import { difficultyLabel } from '../../lib/roundId'
import { formatDate, formatDuration } from '../../lib/format'
import styles from './Home.module.css'

function Ladder() {
  return (
    <div className={styles.ladder} aria-hidden="true">
      <p className={styles.ladderLabel}>Position is points</p>
      <ol className={styles.rungs}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <li key={n} className={n === 7 ? styles.rungHot : styles.rung}>
            <span className={styles.rungNum}>{n}</span>
            <span className={styles.rungBar} style={{ width: `${100 - (n - 1) * 6.5}%` }} />
            {n === 7 ? <span className={styles.rungPts}>+7</span> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

export function Home() {
  useDocumentTitle('Top 10 Trivia: six questions, one clock')
  const app = useApp()
  const dailyDate = useToday()
  const tick = useStorageTick()
  const data = useAsync(async () => {
    const done = await app.progress.getDaily(dailyDate)
    const all = await app.progress.getAllDaily()
    const played = Object.keys(all).filter((k) => DIFFICULTIES.some((d) => all[k]?.[d]))
    return { done, streak: computeDailyStats(played, dailyDate).currentStreak }
  }, `${dailyDate}|${tick}`).data
  const streak = data?.streak ?? 0
  const daily = summarizeDaily(data?.done ?? {})
  const done = daily.played
  const total = daily.total
  const state = done === 0 ? 'fresh' : done === 3 ? 'done' : 'progress'
  const nextIndex = DIFFICULTIES.findIndex((d) => !data?.done[d])
  const nextUp = difficultyLabel(DIFFICULTIES[nextIndex] ?? 'hard')
  const dots: DotStatus[] = DIFFICULTIES.map((d, i) =>
    data?.done[d] ? 'hit' : i === nextIndex ? 'current' : 'todo',
  )

  return (
    <div className={styles.home}>
      <div className={styles.left}>
        <div className={styles.hero}>
          <h1 className={styles.title}>
            <span>Six questions.</span> <span className={styles.accent}>One clock.</span>
          </h1>
          <p className={styles.sub}>One shot at each Top 10.</p>
        </div>
        <LinkButton to="/daily" size="lg" className={styles.primary}>
          Play today's Daily
        </LinkButton>
        <p className={styles.streak}>
          {streak >= 1 ? (
            <>
              <span className={styles.streakDot} aria-hidden="true" />
              {streak}-day streak
            </>
          ) : (
            'Finish a Daily to start a streak.'
          )}
        </p>
        <LinkButton to="/unlimited" variant="secondary" size="lg" className={styles.secondary}>
          Play Unlimited
        </LinkButton>
        <p className={styles.links}>
          <Link to="/how-to-play">How to play</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/stats">Stats</Link>
        </p>
      </div>

      <div className={styles.right}>
        <Card as="section" tone="accent" className={styles.daily} aria-labelledby="daily-card">
          <p className={styles.dailyHead} id="daily-card">
            Daily · {formatDate(dailyDate)}
          </p>
          {state === 'fresh' ? (
            <>
              <p className={styles.dailyMain}>3 rounds: Easy, Medium, Hard</p>
              <p className={styles.dailyNote}>
                {DIFFICULTIES.map(
                  (d) => `${difficultyLabel(d)} ${formatDuration(durationFor(d))}`,
                ).join(' · ')}
                . New questions at midnight UK time.
              </p>
            </>
          ) : state === 'progress' ? (
            <>
              <p className={styles.dailyMain}>{done} of 3 rounds done</p>
              <p className={styles.dailyNote}>Next up: {nextUp}</p>
              <p className={styles.dailyNote}>{formatDailyTotal(total, done)}</p>
              <DailyScores daily={daily} />
            </>
          ) : (
            <>
              <p className={styles.dailyMain}>Today's Daily is done. {total} / 180.</p>
              <Link to={`/daily/${dailyDate}/summary`} className={styles.dailyLink}>
                View summary
              </Link>
              <DailyScores daily={daily} />
            </>
          )}
          {state === 'done' ? null : (
            <ProgressDots
              statuses={dots}
              label={`${done} of 3 rounds done`}
              className={styles.dailyDots}
            />
          )}
        </Card>
        <Ladder />
      </div>
    </div>
  )
}

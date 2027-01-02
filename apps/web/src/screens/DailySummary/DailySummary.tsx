import { Link, useParams } from 'react-router'
import { AdSlot } from '../../components/AdSlot'
import { LinkButton } from '../../components/Button'
import { Loading } from '../../components/Loading'
import { SaveProgressCard } from '../../components/SaveProgressCard'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { InstallCard } from '../../components/InstallCard'
import { LoadFailed } from '../../components/LoadFailed'
import { NextDaily } from '../../components/NextDaily'
import { AchievementNews } from '../../components/AchievementNews'
import { DayRevealList } from '../../components/DayRevealList'
import { ReminderCard } from '../../components/ReminderCard'
import { ScoreCurve } from '../../components/ScoreCurve'
import { ChallengeLine } from '../../components/ChallengeLine'
import { STREAK_RESTED } from '../../components/streakRested'
import { StreakFlame } from '../../components/StreakFlame'
import { ShareResult } from '../../components/ShareResult'
import {
  buildShareText,
  DAILY_TOTAL_MS,
  DIFFICULTIES,
  durationFor,
  formatPoints,
  isDateKey,
  scorecardLink,
} from '@t10/domain'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useFlameLighting } from '../../hooks/useFlameLighting'
import { useToday } from '../../hooks/useToday'
import { formatDate, formatDuration } from '../../lib/format'
import { leagueLine } from '../../lib/leagueTarget'
import { shareUrl } from '../../lib/usage'
import { dayScorecard } from '../../lib/shareCard'
import { difficultyLabel } from '../../lib/roundId'
import styles from './DailySummary.module.css'

export function DailySummary() {
  const { date = '' } = useParams()
  const app = useApp()
  useDocumentTitle('Daily summary · Tengle')
  const loaded = useAsync(async () => (isDateKey(date) ? app.views.daily(date) : null), date)
  const data = loaded.data
  const today = useToday()
  // A closed day (ADR-0026): how everyone did, for the levels this player finished.
  const reveals = useAsync(
    async () => {
      if (!isDateKey(date) || date >= today || !data) return []
      const done = data.summary.rounds.filter((x) => x.result).map((x) => x.difficulty)
      const all = await Promise.all(done.map((d) => app.views.dayReveal(date, d)))
      return all.filter((x) => x !== null)
    },
    `reveal:${date}:${today}:${data?.summary.played ?? ''}`,
  ).data
  const league = useAsync(() => leagueLine(app.views), `league|${date}`).data
  // ADR-0017: the combined curve, once all three difficulties are finished. Null in local mode.
  const placed = useAsync(
    async () => {
      if (!isDateKey(date) || data?.summary.played !== DIFFICULTIES.length) return null
      return app.views.distribution(date, 'combined')
    },
    `curve:${date}:${data?.summary.played ?? ''}`,
  ).data

  const streakToday = date === today && !!data && data.summary.played > 0
  const catching = useFlameLighting(app.progress, streakToday ? date : null)

  if (loaded.error) return <LoadFailed onRetry={loaded.reload} />
  if (data === undefined) return <Loading />
  const daily = data?.summary ?? null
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
  const { current: streak, longest: best } = data.streak
  const scores = Object.fromEntries(
    daily.rounds.flatMap((r) => (r.result ? [[r.difficulty, r.result.score]] : [])),
  )
  const path = scorecardLink(date, daily.rounds, today)
  const challengeUrl = path && `${window.location.origin}${path}`
  const placing = { topPercent: placed?.you?.topPercent ?? null, isToday: date === today }
  const shareText = buildShareText({
    kind: 'daily-summary',
    dateKey: date,
    daily,
    streak,
    url: challengeUrl ?? shareUrl(),
    ...placing,
  })

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Daily · {formatDate(date)}</h1>
        <p className={styles.totalRow}>
          <span className="sr-only">Total: </span>
          <span className={styles.total}>{total}</span>
          <span className={styles.played}>
            {' '}
            · {played} of {DIFFICULTIES.length} played
          </span>
        </p>
        <ChallengeLine dateKey={date} scores={scores} className={styles.challenge} />
        {streak > 0 ? (
          <p className={styles.flame}>
            <StreakFlame lit={!streakToday || catching !== undefined} catching={catching} />
            {streak}-day streak
          </p>
        ) : null}
        {date === today && streak > 0 && data.streak.rested ? (
          <p className={styles.rested}>{STREAK_RESTED}</p>
        ) : null}
        <p className={styles.streak}>
          {formatDuration(DAILY_TOTAL_MS)} on the clock <span aria-hidden="true">·</span> Best
          streak: {best} {best === 1 ? 'day' : 'days'}
        </p>
        <AchievementNews />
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
                  <span className={styles.pts}>{formatPoints(result.score)}</span>
                  <span
                    className={styles.pattern}
                    role="img"
                    aria-label={`${result.records.filter((r) => r.points > 0).length} of 6 questions scored`}
                  >
                    {result.records.map((r, i) => (
                      <span key={i} className={r.points > 0 ? styles.on : styles.off} />
                    ))}
                  </span>
                  {date === today ? (
                    // The latest round at this level is today's: the summary itself carries no round ids.
                    <Link className={styles.answers} to={`/play/daily-${d}/results`}>
                      {difficultyLabel(d)} answers
                    </Link>
                  ) : null}
                </>
              ) : (
                <span className={`${styles.pts} ${styles.unplayed}`}>Not played</span>
              )}
            </Card>
          </li>
        ))}
      </ol>

      {placed ? <ScoreCurve distribution={placed} /> : null}
      {reveals ? <DayRevealList reveals={reveals} /> : null}

      <div className={styles.side}>
        <div className={styles.actions}>
          <ShareResult
            title="Tengle Daily"
            text={shareText}
            card={dayScorecard(daily, date, streak, placing)}
            challengeUrl={challengeUrl}
            fileName={`tengle-daily-${date}.png`}
          />
          <LinkButton to="/stats" size="lg" variant="secondary">
            View stats
          </LinkButton>
        </div>
        {league ? (
          <Link to="/league" className={styles.league}>
            <span className={styles.leagueHead}>{league.place}</span>
            {league.target ? <span>{league.target}</span> : null}
          </Link>
        ) : null}
        <SaveProgressCard returnTo="daily" />
        <ReminderCard offer />
        <InstallCard />
        <NextDaily className={styles.reset} />
        {date === today ? (
          <p className={styles.reset}>
            Missed a day? <Link to="/play-more">Play the last 3 Dailies</Link>
          </p>
        ) : null}
        <AdSlot />
      </div>
    </div>
  )
}

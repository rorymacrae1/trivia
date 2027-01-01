import { Link } from 'react-router'
import { Card } from '../../components/Card'
import { DailyScores } from '../../components/DailyScores'
import { GetAppButton } from '../../components/GetAppButton'
import { ImportOffer } from '../../components/ImportOffer'
import { LatestAwards } from '../../components/LatestAwards'
import { LinkButton } from '../../components/Button'
import { ProgressDots, type DotStatus } from '../../components/ProgressDots'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import {
  addDays,
  DIFFICULTIES,
  durationFor,
  formatPoints,
  summarizeDaily,
  type Difficulty,
} from '@t10/domain'
import { DATA_SOURCE, type DataSource } from '../../data/source'
import { STREAK_RESTED } from '../../components/streakRested'
import { StreakFlame } from '../../components/StreakFlame'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useOnline } from '../../hooks/useOnline'
import { useStorageTick, useToday } from '../../hooks/useToday'
import { difficultyLabel } from '../../lib/roundId'
import { formatDate, formatDuration } from '../../lib/format'
import { leagueLine } from '../../lib/leagueTarget'
import { NextDaily } from '../../components/NextDaily'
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

/** `source` is for tests: the day reveal (ADR-0026) exists only on the server. */
export function Home({ source = DATA_SOURCE }: { source?: DataSource }) {
  useDocumentTitle('Tengle: Top 10 Trivia')
  const app = useApp()
  const dailyDate = useToday()
  const tick = useStorageTick()
  const online = useOnline()
  const data = useAsync(() => app.views.daily(dailyDate), `${dailyDate}|${tick}`).data
  const offer = useAsync(() => app.historyImport.offer(), 'import-offer').data ?? 0
  const streak = data?.streak.current ?? 0
  const daily = data?.summary ?? summarizeDaily({})
  const isDone = (d: Difficulty) => daily.rounds.some((r) => r.difficulty === d && r.result)
  const done = daily.played
  const total = daily.total
  const state = done === 0 ? 'fresh' : done === 3 ? 'done' : 'progress'
  const nextIndex = DIFFICULTIES.findIndex((d) => !isDone(d))
  const nextUp = difficultyLabel(DIFFICULTIES[nextIndex] ?? 'hard')
  const resume = DIFFICULTIES.find((d) => data?.playing.includes(d))
  const play =
    state === 'fresh'
      ? { to: '/daily', label: "Play today's Daily" }
      : state === 'progress'
        ? resume
          ? { to: `/play/daily-${resume}/intro`, label: `Resume ${difficultyLabel(resume)}` }
          : {
              to: `/play/daily-${DIFFICULTIES[nextIndex] ?? 'hard'}/intro`,
              label: `Play ${nextUp}`,
            }
        : { to: `/daily/${data?.dateKey ?? dailyDate}/summary`, label: "See today's summary" }
  const league = useAsync(() => leagueLine(app.views), `league|${dailyDate}|${tick}`).data
  // Yesterday's Daily, if played: on the server its summary now shows how everyone did (ADR-0026).
  const yesterday = addDays(dailyDate, -1)
  const playedYesterday =
    useAsync(
      async () => (source === 'api' ? (await app.views.daily(yesterday)).summary.played : 0),
      `y|${yesterday}|${tick}|${source}`,
    ).data ?? 0
  const dots: DotStatus[] = DIFFICULTIES.map((d, i) =>
    isDone(d) ? 'hit' : i === nextIndex ? 'current' : 'todo',
  )

  return (
    <div className={styles.home}>
      <div className={styles.left}>
        {offer > 0 ? (
          <ImportOffer
            count={offer}
            className={styles.offer}
            onAccept={() => app.historyImport.run()}
            onDecline={() => app.historyImport.decline()}
          />
        ) : null}
        <div className={styles.hero}>
          <h1 className={styles.title}>
            <span>Six questions.</span> <span className={styles.accent}>One clock.</span>
          </h1>
          <p className={styles.sub}>One shot at each Top 10.</p>
        </div>
        <LinkButton
          to={play.to}
          size="lg"
          className={styles.primary}
          needsConnection={state !== 'done'}
        >
          {play.label}
        </LinkButton>
        <p className={styles.streak}>
          {streak >= 1 ? (
            <>
              <StreakFlame lit={done > 0} />
              {streak}-day streak
              {data?.streak.rested ? <span className={styles.rested}>{STREAK_RESTED}</span> : null}
            </>
          ) : !data && !online ? (
            'Reconnect to see your streak.'
          ) : (
            'Finish a Daily to start a streak.'
          )}
        </p>
        <LinkButton
          to="/play-more"
          variant="secondary"
          size="lg"
          className={styles.secondary}
          needsConnection
        >
          Play more
        </LinkButton>
        <GetAppButton className={styles.getApp} />
        <p className={styles.links}>
          <Link to="/how-to-play">How to play</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/stats">Stats</Link>
          {playedYesterday > 0 ? (
            <>
              <span aria-hidden="true"> · </span>
              <Link to={`/daily/${yesterday}/summary`}>How everyone did in the last Daily</Link>
            </>
          ) : null}
        </p>
      </div>

      <div className={styles.right}>
        <Card as="section" tone="accent" className={styles.daily} aria-labelledby="daily-card">
          <p className={styles.dailyHead} id="daily-card">
            Daily · {formatDate(data?.dateKey ?? dailyDate)}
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
              <p className={styles.dailyNote}>{formatPoints(total)} so far</p>
              <DailyScores daily={daily} />
            </>
          ) : (
            <>
              <p className={styles.dailyMain}>Today's Daily is done. {formatPoints(total)}.</p>
              <DailyScores daily={daily} />
              <NextDaily className={styles.dailyNote} />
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
        {league ? (
          <Link to="/league" className={styles.league}>
            <span className={styles.leagueHead}>{league.place}</span>
            {league.target ? <span className={styles.leagueTarget}>{league.target}</span> : null}
          </Link>
        ) : null}
        <LatestAwards className={styles.awards} />
        <Ladder />
      </div>
    </div>
  )
}

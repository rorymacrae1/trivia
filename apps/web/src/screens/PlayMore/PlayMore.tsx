import { DIFFICULTIES, formatPoints } from '@t10/domain'
import { LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import type { CatchUpLevel } from '../../data/views/types'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useOnline } from '../../hooks/useOnline'
import { useStorageTick, useToday } from '../../hooks/useToday'
import { formatDate } from '../../lib/format'
import { catchUpRouteId, difficultyLabel } from '../../lib/roundId'
import styles from './PlayMore.module.css'

function Level({ date, level }: { date: string; level: CatchUpLevel }) {
  const label = difficultyLabel(level.difficulty)
  if (level.state === 'played') {
    return (
      <div className={styles.level}>
        <span>{label}</span>
        <span className={styles.score}>{formatPoints(level.score ?? 0)}</span>
      </div>
    )
  }
  if (level.state === 'unavailable') {
    return (
      <div className={styles.level}>
        <span>{label}</span>
        <span className={styles.note}>Not available</span>
      </div>
    )
  }
  const verb = level.state === 'playing' ? 'Resume' : 'Play'
  return (
    <LinkButton
      to={`/play/${catchUpRouteId(date, level.difficulty)}/intro`}
      variant="secondary"
      needsConnection
      className={styles.level}
      aria-label={`${verb} ${label}, ${formatDate(date)}`}
    >
      <span>{label}</span>
      <span className={styles.verb}>{verb}</span>
    </LinkButton>
  )
}

/** Everything beyond today's Daily: the last few Dailies, for practice (ADR-0029), and Unlimited. */
export function PlayMore() {
  useDocumentTitle('Play more · Tengle')
  const app = useApp()
  const online = useOnline()
  const today = useToday()
  const tick = useStorageTick()
  const loaded = useAsync(async () => {
    await app.rounds.settle()
    return app.views.catchUp(today)
  }, `${today}|${tick}`)

  return (
    <div className={styles.page}>
      <header>
        <h1 className={styles.title}>Play more</h1>
      </header>
      <div className={styles.cards}>
        <Card as="section" className={styles.card} aria-labelledby="catch-up">
          <h2 id="catch-up" className={styles.head}>
            Missed a Daily?
          </h2>
          <p className={styles.body}>
            Play any level you missed in the last 3 days, once each. It's practice, so your streak
            and league points stay as they are.
          </p>
          {loaded.error ? (
            <p role="alert" className={styles.body}>
              {online
                ? "Couldn't load past Dailies. Check your connection and try again."
                : "Past Dailies show here when you're back online."}
            </p>
          ) : null}
          {loaded.data?.length === 0 ? (
            <p className={styles.body}>No past Dailies to play right now.</p>
          ) : null}
          <ul className={styles.days}>
            {(loaded.data ?? []).map((day) => (
              <li key={day.dateKey}>
                <h3 className={styles.date}>{formatDate(day.dateKey)}</h3>
                <ul className={styles.levels}>
                  {DIFFICULTIES.flatMap(
                    (d) => day.levels.find((l) => l.difficulty === d) ?? [],
                  ).map((level) => (
                    <li key={level.difficulty}>
                      <Level date={day.dateKey} level={level} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Card>
        <Card as="section" className={styles.card} aria-labelledby="unlimited">
          <h2 id="unlimited" className={styles.head}>
            Unlimited
          </h2>
          <p className={styles.body}>
            Pick your categories and level, and play as many rounds as you like.
          </p>
          <LinkButton to="/unlimited" size="lg" needsConnection>
            Play Unlimited
          </LinkButton>
        </Card>
      </div>
    </div>
  )
}

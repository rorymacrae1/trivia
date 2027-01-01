import { Link, Navigate, useLocation } from 'react-router'
import { Card } from '../../components/Card'
import { Chip } from '../../components/Chip'
import { LinkButton } from '../../components/Button'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { NextDaily } from '../../components/NextDaily'
import { ScoringExample } from '../../components/ScoringExample'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useOnline } from '../../hooks/useOnline'
import { useScoringExample } from '../../hooks/useScoringExample'
import { useStorageTick, useToday } from '../../hooks/useToday'
import { difficultyLabel } from '../../lib/roundId'
import {
  DAILY_TOTAL_MS,
  DIFFICULTIES,
  durationFor,
  formatPoints,
  type Difficulty,
} from '@t10/domain'
import { formatDuration } from '../../lib/format'
import styles from './Daily.module.css'

const RULE: Record<Difficulty, string> = {
  easy: 'Guess again every time',
  medium: 'One second guess, one reveal',
  hard: 'No help. A miss resets your score',
}

export function Daily() {
  useDocumentTitle('Daily · Tengle')
  const app = useApp()
  const { search } = useLocation()
  const online = useOnline()
  const today = useToday()
  const tick = useStorageTick()
  const loaded = useAsync(async () => {
    const active = await app.rounds.settle()
    const { dateKey, levels } = await app.views.dailyLevels(today)
    return {
      dateKey,
      levels: levels.map((l) =>
        active === `daily-${l.difficulty}` ? { ...l, state: 'playing' } : l,
      ),
    }
  }, `${today}|${tick}`)
  // What the app already knows shows at once, and the answer replaces it: usually the same, so nothing changes.
  const data = loaded.data ?? (loaded.error ? undefined : app.views.knownDailyLevels(today))
  const example = useScoringExample()
  // A round in progress has its clock running: nothing goes in the way of it.
  const idle = loaded.data !== undefined && loaded.data.levels.every((l) => l.state !== 'playing')

  // Nothing left to play: today's summary takes this page's place until the next Daily. The query goes along, because
  // signing in can end here and its message is read from there.
  if (data?.levels.every((l) => l.state === 'played')) {
    return (
      <>
        <Navigate replace to={{ pathname: `/daily/${data.dateKey}/summary`, search }} />
        <Loading />
      </>
    )
  }

  return (
    <div className={styles.page}>
      {example.due && idle ? <ScoringExample onClose={example.seen} /> : null}
      <header className={styles.head}>
        <h1 className={styles.title}>Daily</h1>
        <p className={styles.intro}>
          Same questions for everyone today, in any order. Three rounds, one attempt each,{' '}
          {formatDuration(DAILY_TOTAL_MS)} on the clock in all.
        </p>
      </header>

      {loaded.error ? <LoadFailed level="h2" onRetry={loaded.reload} /> : null}

      <ol className={styles.rounds}>
        {DIFFICULTIES.map((d, i) => {
          const label = difficultyLabel(d)
          const level = data?.levels.find((l) => l.difficulty === d)
          const played = level?.state === 'played'
          const ready = level !== undefined && !played
          const inProgress = level?.state === 'playing'
          const body = (
            <>
              <span className={styles.num} aria-hidden="true">
                {i + 1}
              </span>
              <span className={styles.roundName}>
                {label}
                <span className={styles.roundTime}>{formatDuration(durationFor(d))}</span>
                <span className={styles.roundRule}>{RULE[d]}</span>
              </span>
              <span className={styles.roundState}>
                {played ? (
                  <Chip tone="gold">{formatPoints(level.score ?? 0)}</Chip>
                ) : ready ? (
                  <Chip tone={online ? 'blue' : undefined}>
                    {!online ? 'Offline' : inProgress ? 'In progress' : 'Ready'}
                  </Chip>
                ) : null}
              </span>
            </>
          )
          return (
            <li key={d}>
              {ready ? (
                <Card tone={online ? 'accent' : 'default'} className={styles.round}>
                  <LinkButton
                    to={`/play/daily-${d}/intro`}
                    variant="ghost"
                    needsConnection
                    className={styles.roundLink}
                    aria-label={`${label}, ${!online ? 'offline' : inProgress ? 'in progress. Resume round' : 'ready. Start round'}, ${formatDuration(durationFor(d))}`}
                  >
                    {body}
                  </LinkButton>
                </Card>
              ) : (
                <Card className={styles.round}>
                  <div className={styles.roundLink}>{body}</div>
                </Card>
              )}
            </li>
          )
        })}
      </ol>

      <NextDaily className={styles.reset} />
      <p className={styles.reset}>
        Missed a day? <Link to="/play-more">Play the last 3 Dailies</Link>
      </p>
    </div>
  )
}

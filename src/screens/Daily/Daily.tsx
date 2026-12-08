import { Card } from '../../components/Card'
import { Chip } from '../../components/Chip'
import { LinkButton } from '../../components/Button'
import { NextDaily } from '../../components/NextDaily'
import { settleActive } from '../../hooks/game'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useStorageTick, useToday } from '../../hooks/useToday'
import { DIFFICULTIES } from '../../data/categories'
import { difficultyLabel } from '../../lib/roundId'
import { DAILY_TOTAL_MS, durationFor } from '../../domain'
import { formatDuration } from '../../lib/format'
import styles from './Daily.module.css'

export function Daily() {
  useDocumentTitle('Daily · Top 10 Trivia')
  const app = useApp()
  const today = useToday()
  const tick = useStorageTick()
  const data = useAsync(async () => {
    const active = await settleActive(app)
    return { active, done: await app.progress.getDaily(today) }
  }, `${today}|${tick}`).data

  const done = data?.done ?? {}
  const doneCount = DIFFICULTIES.filter((d) => done[d]).length
  const allDone = doneCount === DIFFICULTIES.length

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Daily</h1>
        <p className={styles.intro}>
          Same questions for everyone today, in any order. Three rounds, one attempt each,{' '}
          {formatDuration(DAILY_TOTAL_MS)} on the clock in all.
        </p>
      </header>

      {allDone ? (
        <>
          <p className={styles.banner} role="status">
            All three rounds complete. Come back tomorrow.
          </p>
          <LinkButton to={`/daily/${today}/summary`}>View summary</LinkButton>
        </>
      ) : null}

      <ol className={styles.rounds}>
        {DIFFICULTIES.map((d, i) => {
          const label = difficultyLabel(d)
          const result = done[d]
          const ready = data !== undefined && !result
          const inProgress = data?.active?.roundId === `daily-${d}`
          const body = (
            <>
              <span className={styles.num} aria-hidden="true">
                {i + 1}
              </span>
              <span className={styles.roundName}>
                {label}
                <span className={styles.roundTime}>{formatDuration(durationFor(d))}</span>
              </span>
              <span className={styles.roundState}>
                {result ? (
                  <Chip tone="gold">
                    {result.score} / {result.maxScore}
                  </Chip>
                ) : ready ? (
                  <Chip tone="blue">{inProgress ? 'In progress' : 'Ready'}</Chip>
                ) : null}
              </span>
            </>
          )
          return (
            <li key={d}>
              {ready ? (
                <Card tone="accent" className={styles.round}>
                  <LinkButton
                    to={`/play/daily-${d}/intro`}
                    variant="ghost"
                    className={styles.roundLink}
                    aria-label={`${label}, ${inProgress ? 'in progress. Resume round' : 'ready. Start round'}, ${formatDuration(durationFor(d))}`}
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
    </div>
  )
}

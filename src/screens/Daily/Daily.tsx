import { useSearchParams } from 'react-router'
import { Card } from '../../components/Card'
import { Chip } from '../../components/Chip'
import { Icon } from '../../components/Icon'
import { LinkButton } from '../../components/Button'
import { NextDaily } from '../../components/NextDaily'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { DIFFICULTIES } from '../../data/categories'
import { dailyScores, dailyStateFrom, difficultyLabel } from '../../mocks'
import styles from './Daily.module.css'

export function Daily() {
  useDocumentTitle('Daily · Top 10 Trivia')
  const [params] = useSearchParams()
  const state = dailyStateFrom(params.get('state'))
  const doneCount = state === 'done' ? 3 : state === 'progress' ? 1 : 0

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Daily</h1>
        <p className={styles.intro}>
          Same questions for everyone today. Three rounds, one attempt each.
        </p>
      </header>

      {state === 'done' ? (
        <p className={styles.banner} role="status">
          All three rounds complete. Come back tomorrow.
        </p>
      ) : null}

      <ol className={styles.rounds}>
        {DIFFICULTIES.map((d, i) => {
          const label = difficultyLabel(d)
          const isDone = i < doneCount
          const ready = i === doneCount
          const previous = difficultyLabel(DIFFICULTIES[i - 1] ?? 'easy')
          const body = (
            <>
              <span className={styles.num} aria-hidden="true">
                {i + 1}
              </span>
              <span className={styles.roundName}>{label}</span>
              <span className={styles.roundState}>
                {isDone ? (
                  <Chip tone="gold">{dailyScores[d]} / 60</Chip>
                ) : ready ? (
                  <Chip tone="blue">Ready</Chip>
                ) : (
                  <Chip>
                    <Icon name="lock" size={14} />
                    Locked
                  </Chip>
                )}
              </span>
              {!isDone && !ready ? (
                <span className={styles.helper}>Finish {previous} first.</span>
              ) : null}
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
                    aria-label={`${label}, ready. Start round`}
                  >
                    {body}
                  </LinkButton>
                </Card>
              ) : (
                <Card className={styles.round} data-locked={!isDone || undefined}>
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

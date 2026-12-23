import type { DayReveal } from '@t10/contracts'
import { difficultyLabel } from '../lib/roundId'
import { Card } from './Card'
import styles from './DayRevealList.module.css'

/** How everyone did on a closed day (ADR-0026): per question, the answer most found and the one fewest found. */
export function DayRevealList({ reveals }: { reveals: readonly DayReveal[] }) {
  const shown = reveals.filter((r) => r.questions && r.questions.length > 0)
  if (shown.length === 0) return null
  return (
    <section className={styles.wrap} aria-labelledby="day-reveal">
      <h2 id="day-reveal" className={styles.head}>
        How everyone did
      </h2>
      {shown.map((r) => (
        <Card key={r.difficulty} className={styles.level}>
          <h3 className={styles.levelHead}>
            {difficultyLabel(r.difficulty)}{' '}
            <span className={styles.players}>· {r.players} players</span>
          </h3>
          <ol className={styles.list}>
            {r.questions?.map((q) => (
              <li key={q.position} className={styles.item}>
                <p className={styles.prompt}>{q.prompt}</p>
                <p className={styles.line}>
                  {q.most ? (
                    <>
                      Most found: <strong>{q.most.canonical}</strong> ({q.most.percent}%)
                      <span aria-hidden="true"> · </span>
                    </>
                  ) : null}
                  {q.least.percent === 0 ? 'Nobody found' : 'Fewest found'}:{' '}
                  <strong>{q.least.canonical}</strong>
                  {q.least.percent === 0 ? '' : ` (${q.least.percent}%)`}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      ))}
    </section>
  )
}

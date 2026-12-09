import type { DailySummaryData } from '@t10/domain'
import { difficultyLabel } from '../lib/roundId'
import styles from './DailyScores.module.css'

/** A played round shows its score, even 0. An unplayed round shows "Not played", never 0. */
export function DailyScores({ daily, className }: { daily: DailySummaryData; className?: string }) {
  return (
    <ul className={[styles.list, className].filter(Boolean).join(' ')}>
      {daily.rounds.map(({ difficulty, result }) => (
        <li key={difficulty} className={styles.item}>
          <span className={styles.name}>{difficultyLabel(difficulty)}</span>
          {result ? (
            <span className={styles.score}>{result.score} / 60</span>
          ) : (
            <span className={styles.none}>Not played</span>
          )}
        </li>
      ))}
    </ul>
  )
}

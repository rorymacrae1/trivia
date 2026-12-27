import type { CSSProperties } from 'react'
import { cx } from './cx'
import styles from './LeagueExample.module.css'

/** A made-up day's Daily, one score a round. */
export const ROUNDS = [
  { name: 'Easy', score: 34 },
  { name: 'Medium', score: 27 },
  { name: 'Hard', score: 18 },
] as const
export const DAY_TOTAL = ROUNDS.reduce((sum, r) => sum + r.score, 0)

/** The rounds go in one at a time, then their total goes on to the league. */
export const LEAGUE_PARTS = ROUNDS.length + 1

const BEFORE = 286
const OTHERS = [
  { name: 'BoldFalcon', points: 412 },
  { name: 'QuietOtter', points: 371 },
  { name: 'LuckyMaple', points: 352 },
  { name: 'SwiftComet', points: 318 },
]

/** The player's place among the others, and theirs around them, on `mine` points. */
function standings(mine: number) {
  const rows = [
    ...OTHERS.map((o) => ({ ...o, you: false })),
    { name: 'You', points: mine, you: true },
  ]
  return rows.map((r) => ({ ...r, rank: 1 + rows.filter((o) => o.points > r.points).length }))
}

/**
 * How a Daily's three scores become one, and that one goes on the month's league total (ADR-0037). `parts` is how
 * many of `LEAGUE_PARTS` are in. A picture only: the text beside it says the same.
 */
export function LeagueExample({ parts, className }: { parts: number; className?: string }) {
  const total = ROUNDS.slice(0, parts).reduce((sum, r) => sum + r.score, 0)
  const added = parts >= LEAGUE_PARTS
  return (
    <div className={cx(styles.board, className)} aria-hidden="true">
      <div className={styles.rounds}>
        {ROUNDS.map((r, i) => (
          <div key={r.name} className={cx(styles.round, i < parts && styles.in)}>
            <span>{r.name}</span>
            <strong>{i < parts ? r.score : '–'}</strong>
          </div>
        ))}
      </div>
      <div className={styles.total}>
        <span>Today's Daily</span>
        <strong>{total}</strong>
      </div>
      <p className={styles.label}>League total this month</p>
      <div className={styles.standings}>
        {standings(added ? BEFORE + DAY_TOTAL : BEFORE).map((r) => (
          <div
            key={r.name}
            className={cx(styles.place, r.you && styles.you)}
            style={{ '--place': r.rank } as CSSProperties}
          >
            <span>{r.rank}</span>
            <span>{r.name}</span>
            {r.you && added ? <span className={styles.gain}>+{DAY_TOTAL}</span> : null}
            <strong>{r.points}</strong>
          </div>
        ))}
      </div>
    </div>
  )
}

import type { LeagueOutcome, LeagueStanding } from '@t10/contracts'
import { cx } from './cx'
import styles from './LeagueTable.module.css'

const MARK: Record<LeagueOutcome, string> = { promoted: '▲', stayed: '', relegated: '▼' }
const MEANING: Record<LeagueOutcome, string> = {
  promoted: 'going up',
  stayed: 'staying',
  relegated: 'going down',
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** The league in order. Direction is said in words as well as colour and arrow. */
export function LeagueTable({ standings }: { standings: readonly LeagueStanding[] }) {
  return (
    <table className={styles.table}>
      <caption className={styles.hidden}>Players in your league, highest points first</caption>
      <thead className={styles.hidden}>
        <tr>
          <th scope="col">Place</th>
          <th scope="col">Player</th>
          <th scope="col">Points</th>
        </tr>
      </thead>
      <tbody>
        {standings.map((s) => (
          <tr
            key={s.rank}
            className={cx(styles.row, styles[s.outcome], s.you && styles.you)}
            aria-current={s.you ? 'true' : undefined}
          >
            <td className={styles.rank}>
              {s.rank}
              <span className={styles.mark} aria-hidden="true">
                {MARK[s.outcome]}
              </span>
              <span className={styles.hidden}>, {MEANING[s.outcome]}</span>
            </td>
            <th scope="row" className={styles.player}>
              <span className={styles.name}>
                {s.username}
                {s.you ? ' (you)' : ''}
              </span>
              <span className={styles.days}>{days(s.daysPlayed)} played</span>
            </th>
            <td className={styles.points}>{s.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

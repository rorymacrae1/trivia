import { useLayoutEffect, useRef } from 'react'
import type { LeagueBoardStanding, LeagueOutcome } from '@t10/contracts'
import { medalAwardOf } from '@t10/domain'
import { prefersReducedMotion } from '../lib/motion'
import { cx } from './cx'
import { MedalIcon } from './MedalIcon'
import { medalTitle } from './medalNames'
import styles from './LeagueTable.module.css'

const MARK: Record<LeagueOutcome, string> = { promoted: '▲', stayed: '', relegated: '▼' }
const MEANING: Record<LeagueOutcome, string> = {
  promoted: 'going up',
  stayed: 'staying',
  relegated: 'going down',
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** A place in the league. Without `outcome` (a difficulty's board) nothing says who moves. */
export type TableRow = LeagueBoardStanding & {
  outcome?: LeagueOutcome | undefined
  /** Under the name, instead of the days played. */
  detail?: string
  /** The medals the player chose to show, in private leagues only (ADR-0048 §8). */
  medals?: readonly { id: string; tier: string }[] | undefined
  /** The number as shown, when it isn't plain points, like "41.5". */
  shown?: string
}

const CLIMB_MS = 900
const CLIMB_DELAY_MS = 350

/** Slides the player's row up from where it stood, and the rows it passed down into their places. */
function climb(rows: HTMLElement[], mine: number, from: number): Animation[] {
  const me = rows[mine]
  const last = rows[Math.min(from, rows.length - 1)]
  if (!me || !last || last === me || typeof me.animate !== 'function') return []
  const easing = getComputedStyle(me).getPropertyValue('--ease').trim() || 'ease'
  const slide = (el: HTMLElement, y: number) =>
    el.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], {
      duration: CLIMB_MS,
      delay: CLIMB_DELAY_MS,
      easing,
      fill: 'backwards',
    })
  // Rectangles, not `offsetTop`: a positioned row measures from a different parent.
  const here = me.getBoundingClientRect()
  const step = (rows[mine + 1]?.getBoundingClientRect().top ?? here.top) - here.top
  const drop = last.getBoundingClientRect().bottom - here.bottom
  return [slide(me, drop), ...rows.slice(mine + 1, from + 1).map((r) => slide(r, -step))]
}

/** Kept on one line together. One this build doesn't know is left out. */
function Medals({ medals }: { medals: readonly { id: string; tier: string }[] }) {
  const known = medals.flatMap(({ id, tier }) => medalAwardOf(`medal-${id}-${tier}`) ?? [])
  if (known.length === 0) return null
  return (
    <>
      {' '}
      <span className={styles.medals}>
        {known.map(({ medal, tier }) => (
          <span key={medal.id} className={styles.medal}>
            <MedalIcon id={medal.id} tier={tier} size={22} />
            <span className={styles.hidden}>, {medalTitle(medal.id, tier)}</span>
          </span>
        ))}
      </span>
    </>
  )
}

/**
 * The league in order. Direction is said in words as well as colour and arrow. `caption` names what the points
 * are, for a screen reader: all of them, or one difficulty's.
 */
export function LeagueTable({
  standings,
  caption = 'Players in your league, highest points first',
  unit = 'Points',
  climbedFrom = null,
}: {
  standings: readonly TableRow[]
  caption?: string
  /** What the last column holds, for a screen reader. */
  unit?: string
  /** The place the player held when they last looked, if it was lower: their row slides up from it, once. */
  climbedFrom?: number | null
}) {
  const body = useRef<HTMLTableSectionElement>(null)
  const mine = standings.findIndex((s) => s.you)
  const played = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (climbedFrom === null || played.current === climbedFrom || !body.current) return
    if (mine < 0 || prefersReducedMotion()) return
    const slides = climb([...body.current.rows], mine, climbedFrom - 1)
    const done = window.setTimeout(() => {
      played.current = climbedFrom
    }, CLIMB_DELAY_MS)
    return () => {
      window.clearTimeout(done)
      slides.forEach((a) => a.cancel())
    }
  }, [climbedFrom, mine])
  return (
    <table className={styles.table}>
      <caption className={styles.hidden}>{caption}</caption>
      <thead className={styles.hidden}>
        <tr>
          <th scope="col">Place</th>
          <th scope="col">Player</th>
          <th scope="col">{unit}</th>
        </tr>
      </thead>
      <tbody ref={body}>
        {standings.map((s) => (
          <tr
            key={s.rank}
            className={cx(styles.row, s.outcome && styles[s.outcome], s.you && styles.you)}
            aria-current={s.you ? 'true' : undefined}
          >
            <td className={styles.rank}>
              {s.rank}
              {s.outcome ? (
                <>
                  <span className={styles.mark} aria-hidden="true">
                    {MARK[s.outcome]}
                  </span>
                  <span className={styles.hidden}>, {MEANING[s.outcome]}</span>
                </>
              ) : null}
            </td>
            <th scope="row" className={styles.player}>
              <span className={styles.name}>
                {s.username}
                {s.you ? ' (you)' : ''}
                <Medals medals={s.medals ?? []} />
              </span>
              <span className={styles.days}>{s.detail ?? `${days(s.daysPlayed)} played`}</span>
            </th>
            <td className={styles.points}>{s.shown ?? s.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

import { dailyKeyFromInstant } from './dateKey'
import type { DailySummaryData, ScoredRound } from './daily/summary'
import type { RoundResult } from './round/types'
import { questionValues } from './scorecard'

export const SHARE_BRAND = 'Tengle'

export type ShareInput =
  | {
      kind: 'daily-round' | 'catchup-round' | 'unlimited-round'
      result: RoundResult
      url: string
      /** ADR-0017: "Top N%" among everyone who played that Daily; leave out when unknown. A number only. */
      topPercent?: number | null
      /** The Daily being shared is today's. */
      isToday?: boolean
    }
  | {
      kind: 'daily-summary'
      dateKey: string
      daily: DailySummaryData
      streak: number
      url: string
      topPercent?: number | null
      /** The Daily being shared is today's. */
      isToday?: boolean
    }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-12-08" -> "8 Dec 2026". Fixed month names, so the output doesn't depend on ICU data. */
export function formatShareDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-')
  const month = MONTHS[Number(m) - 1]
  return month ? `${Number(d)} ${month} ${y}` : dateKey
}

/** Shades of one idea, like the Scorecard's tiles: the more points, the warmer. Red is points lost on Hard. */
function square(points: number): string {
  if (points < 0) return '🟥'
  if (points === 0) return '⬛'
  if (points <= 3) return '🟦'
  if (points <= 6) return '🟪'
  return points <= 9 ? '🟧' : '🟨'
}

const squares = (r: Pick<ScoredRound, 'records'>) => questionValues(r).map(square).join('')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const SHARE_MODE = {
  'daily-round': 'Daily',
  'catchup-round': 'Daily catch-up',
  'unlimited-round': 'Unlimited',
} as const

const wholePercent = (n: number | null | undefined): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 100

/** "Top 12% today" and "5-day streak", whichever are known. Only whole numbers 1–100 make a placement. */
export function shareNotes(input: {
  topPercent?: number | null | undefined
  isToday?: boolean | undefined
  streak?: number
}): string[] {
  const { topPercent, isToday = false, streak = 0 } = input
  return [
    ...(wholePercent(topPercent) ? [`Top ${topPercent}%${isToday ? ' today' : ''}`] : []),
    ...(streak >= 1 ? [`${streak}-day streak`] : []),
  ]
}

/** Spoiler-free: scores and a coloured square for each question. Never prompts, answers, ranks or categories. */
export function buildShareText(input: ShareInput): string {
  if (input.kind === 'daily-summary') {
    const { rounds, total } = input.daily
    const notes = shareNotes(input)
    return [
      `${SHARE_BRAND}, ${formatShareDate(input.dateKey)}: ${total}`,
      ...(notes.length ? [notes.join(', ')] : []),
      '',
      ...rounds.map(({ difficulty, result }) =>
        result
          ? `${squares(result)} ${cap(difficulty)} ${result.score}`
          : `${cap(difficulty)} not played`,
      ),
      '',
      input.url,
    ].join('\n')
  }

  const r = input.result
  const date = formatShareDate(r.dateKey ?? dailyKeyFromInstant(r.finishedAt))
  const name = [SHARE_BRAND, SHARE_MODE[input.kind], cap(r.difficulty)].join(' ')
  const notes = input.kind === 'daily-round' ? shareNotes(input) : []
  return [
    `${name}${r.timing === 'relaxed' ? ' (untimed)' : ''}, ${date}: ${r.score}`,
    ...notes,
    squares(r),
    '',
    input.url,
  ].join('\n')
}

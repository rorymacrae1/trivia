import { dailyKeyFromInstant } from './dateKey'
import type { DailySummaryData, ScoredRound } from './daily/summary'
import { formatDailyTotal } from './daily/summary'
import type { RoundResult } from './round/types'

export const SHARE_BRAND = 'Top 10 Trivia'

export type ShareInput =
  | {
      kind: 'daily-round' | 'catchup-round' | 'unlimited-round'
      result: RoundResult
      url: string
      /** ADR-0017: "Top N%" among everyone who played that Daily; leave out when unknown. A number only. */
      topPercent?: number | null
    }
  | {
      kind: 'daily-summary'
      dateKey: string
      daily: DailySummaryData
      streak: number
      url: string
      topPercent?: number | null
    }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-12-08" -> "8 Dec 2026". Fixed month names, so the output doesn't depend on ICU data. */
export function formatShareDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-')
  const month = MONTHS[Number(m) - 1]
  return month ? `${Number(d)} ${month} ${y}` : dateKey
}

const hitPattern = (r: ScoredRound) => r.records.map((rec) => (rec.points > 0 ? '▮' : '▯')).join('')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function completion(r: RoundResult): string {
  if (r.endReason === 'expired') return "Time's up"
  if (r.endReason === 'ended') return 'Ended early'
  if (r.endReason === 'busted') return 'Wiped out'
  return 'Finished'
}

const SHARE_MODE = {
  'daily-round': 'Daily',
  'catchup-round': 'Daily catch-up',
  'unlimited-round': 'Unlimited',
} as const

/** " · Top 12%" for a known placement. Only whole numbers 1–100 are used, whatever the caller passes. */
function topLine(topPercent: number | null | undefined): string {
  return typeof topPercent === 'number' &&
    Number.isInteger(topPercent) &&
    topPercent >= 1 &&
    topPercent <= 100
    ? ` · Top ${topPercent}%`
    : ''
}

/** Spoiler-free: scores and hit pattern only. Never prompts, answers, ranks or categories. */
export function buildShareText(input: ShareInput): string {
  if (input.kind === 'daily-summary') {
    const { rounds, total, played } = input.daily
    const streak = input.streak >= 1 ? ` · ${input.streak}-day streak` : ''
    return [
      `${SHARE_BRAND} · Daily · ${formatShareDate(input.dateKey)}`,
      `Total ${formatDailyTotal(total, played)}${topLine(input.topPercent)}${streak}`,
      '',
      ...rounds.map(({ difficulty, result }) => {
        const name = cap(difficulty).padEnd(8)
        return result
          ? `${name}${String(result.score).padStart(2)} / ${result.maxScore}   ${hitPattern(result)}`
          : `${name}Not played`
      }),
      '',
      input.url,
    ].join('\n')
  }

  const r = input.result
  const mode = SHARE_MODE[input.kind]
  const date = formatShareDate(r.dateKey ?? dailyKeyFromInstant(r.finishedAt))
  const head = [SHARE_BRAND, mode, cap(r.difficulty)]
  if (r.timing === 'relaxed') head.push('Relaxed (untimed)')
  head.push(date)
  return [
    head.join(' · '),
    `${r.score} / ${r.maxScore} · ${completion(r)}${input.kind === 'daily-round' ? topLine(input.topPercent) : ''}`,
    hitPattern(r),
    '',
    input.url,
  ].join('\n')
}

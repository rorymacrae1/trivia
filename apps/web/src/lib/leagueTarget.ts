import type { LeagueView } from '@t10/contracts'
import type { PlayerViews } from '../data/views/types'
import { leagueTarget, type LeagueTier, type TargetRow } from '@t10/domain'

export const TIER: Record<LeagueTier, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
}

const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`

/** One line on what the player needs this week, or null when there is nothing useful to say. */
export function leagueTargetText(rows: readonly TargetRow[]): string | null {
  const t = leagueTarget(rows)
  if (!t) return null
  switch (t.kind) {
    case 'top':
      return t.lead > 0 ? `You lead by ${pts(t.lead)}.` : "You're top, level on points."
    case 'promoting':
      return `In the promotion places, ${pts(t.cushion)} clear. Hold it till Sunday.`
    case 'climb':
      return (
        [
          t.pass ? `${pts(t.pass.points)} to pass ${t.pass.name}.` : null,
          t.promotion !== null ? `${pts(t.promotion)} to reach the promotion places.` : null,
        ]
          .filter(Boolean)
          .join(' ') || null
      )
    case 'escape':
      return `${pts(t.safety)} to climb out of the drop zone.`
  }
}

type Waiting = Extract<LeagueView, { status: 'waiting' }>

/** Home's line for a player with no place yet this week. A server from before ADR-0050 asks for a Daily first. */
function waitingLine({ reason, resultsAt }: Waiting): string {
  if (reason === 'play') return "Play a Daily to enter this week's league."
  return resultsAt === undefined
    ? 'Finding your place. Your points are safe.'
    : "Adding up last week's results. Your points are safe."
}

/** What the wait for last week's results is, and until when: the player's own clock, and no time once it has passed. */
export function resultsText(resultsAt: string, now: number): string {
  const at = new Date(resultsAt)
  const when =
    at.getTime() > now
      ? `by ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
      : 'in a few minutes'
  return `We're adding up last week's results. Your points this week are safe, and your new table will be here ${when}.`
}

/** "4th in Gold League" and what it takes, or what a player in leagues is waiting for; null outside leagues. Never throws. */
export async function leagueLine(
  views: Pick<PlayerViews, 'features' | 'league'>,
): Promise<{ place: string; target: string | null } | null> {
  try {
    if (!(await views.features()).leagues) return null
    const league = await views.league()
    if (league.status === 'waiting')
      return { place: `${TIER[league.tier]} League`, target: waitingLine(league) }
    if (league.status !== 'active') return null
    const me = league.standings.find((s) => s.you)
    if (!me) return null
    return {
      place: `${ordinal(me.rank)} in ${TIER[league.tier]} League`,
      target:
        me.daysPlayed === 0
          ? 'Play a Daily to get your first points this week.'
          : leagueTargetText(league.standings),
    }
  } catch {
    return null
  }
}

const HOUR = 3_600_000

/** "3 days left", then hours on the last day. */
export function timeLeft(endsAt: string, now: number): string {
  const ms = Date.parse(endsAt) - now
  if (ms <= 0) return 'This week has ended'
  const days = Math.floor(ms / (24 * HOUR))
  if (days >= 1) return `${days} ${days === 1 ? 'day' : 'days'} left`
  const hours = Math.floor(ms / HOUR)
  return hours >= 1 ? `${hours} ${hours === 1 ? 'hour' : 'hours'} left` : 'Under an hour left'
}

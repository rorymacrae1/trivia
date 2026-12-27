import { catchUpDates } from './daily/catchUp'
import { isDateKey } from './dateKey'
import { DIFFICULTIES, type Difficulty } from './question'
import { formatShareDate, SHARE_BRAND } from './share'

/** Six questions worth up to 10 each. */
const LEVEL_MAX = 60

/** A "beat my score" link (ADR-0036): the scores one player got on a Daily, for a friend to beat. */
export interface Challenge {
  dateKey: string
  /** Only the levels the sender played. */
  scores: Partial<Record<Difficulty, number>>
}

const CODE = /^(?:e(\d{1,2}))?(?:m(\d{1,2}))?(?:h(\d{1,2}))?$/

export const challengeLevels = (c: Challenge): Difficulty[] =>
  DIFFICULTIES.filter((d) => c.scores[d] !== undefined)

/** "/beat/2026-12-27/e34m21": the date and scores are all it holds, so nothing is stored to make a link work. */
export function challengePath(c: Challenge): string {
  const code = challengeLevels(c).map((d) => `${d.charAt(0)}${c.scores[d]}`)
  return `/beat/${c.dateKey}/${code.join('')}`
}

/** Null for anything `challengePath` wouldn't have written. */
export function parseChallenge(dateKey: string, code: string): Challenge | null {
  const m = CODE.exec(code)
  if (!m || code === '' || !isDateKey(dateKey)) return null
  const scores: Challenge['scores'] = {}
  for (const [i, d] of DIFFICULTIES.entries()) {
    const digits = m[i + 1]
    if (digits === undefined) continue
    const score = Number(digits)
    if (score > LEVEL_MAX) return null
    scores[d] = score
  }
  return { dateKey, scores }
}

/** Its questions can still be played: today's Daily, or one open for catch-up (ADR-0029). */
export function isChallengeOpen(dateKey: string, today: string): boolean {
  return dateKey === today || catchUpDates(today).includes(dateKey)
}

export interface ChallengeStanding {
  /** Both totals cover only the sender's levels that the player has finished too. */
  friend: number
  you: number
  max: number
  /** The sender's levels the player hasn't finished. */
  left: Difficulty[]
}

export function challengeStanding(
  c: Challenge,
  mine: Partial<Record<Difficulty, number>>,
): ChallengeStanding {
  const standing: ChallengeStanding = { friend: 0, you: 0, max: 0, left: [] }
  for (const d of challengeLevels(c)) {
    const you = mine[d]
    if (you === undefined) {
      standing.left.push(d)
      continue
    }
    standing.friend += c.scores[d] ?? 0
    standing.you += you
    standing.max += LEVEL_MAX
  }
  return standing
}

export function challengeTotal(c: Challenge): { score: number; max: number } {
  const levels = challengeLevels(c)
  return {
    score: levels.reduce((sum, d) => sum + (c.scores[d] ?? 0), 0),
    max: levels.length * LEVEL_MAX,
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "Easy", "Easy and Hard", "Easy, Medium and Hard". */
export function levelList(levels: readonly Difficulty[]): string {
  const names = levels.map(cap)
  const last = names.pop() ?? ''
  return names.length === 0 ? last : `${names.join(', ')} and ${last}`
}

/** Spoiler-free, like `buildShareText`: levels, date and scores only. */
export function buildChallengeText(c: Challenge, origin: string): string {
  const { score, max } = challengeTotal(c)
  return [
    `Beat my score on ${SHARE_BRAND}: ${score} / ${max}`,
    `Daily · ${levelList(challengeLevels(c))} · ${formatShareDate(c.dateKey)}`,
    'You get the same questions, one attempt each.',
    '',
    `${origin}${challengePath(c)}`,
  ].join('\n')
}

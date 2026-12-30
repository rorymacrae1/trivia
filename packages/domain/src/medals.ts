import type { FinishedPlay } from './achievements'
import { QUESTIONS_PER_ROUND } from './round/types'

/**
 * Medals (ADR-0048): counts that go on, with five tiers. A tier once earned is stored next to the achievements and is
 * never taken away, so ids and targets never change once released. Counts are worked out from the rounds each time.
 */
export const MEDAL_TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond'] as const
export type MedalTier = (typeof MEDAL_TIERS)[number]

interface MedalOf<Id extends string> {
  id: Id
  name: string
  how: string
  /** What is counted: one of them. */
  unit: string
  /** The count for each tier, lowest first. */
  targets: readonly [number, number, number, number, number]
  /** For a category medal, the category. */
  category?: string
}
const medal = <Id extends string>(m: MedalOf<Id>): MedalOf<Id> => m
const category = <Id extends string>(id: Id, name: string, about: string): MedalOf<Id> => ({
  id,
  name,
  how: `Find Top 10 answers about ${about}`,
  unit: 'answer',
  targets: [25, 100, 250, 500, 1000],
  category: id,
})

/** None of the targets of the first four is one that already earns an achievement. */
export const MEDALS = [
  medal({
    id: 'top-10-answers',
    name: 'Top 10 answers',
    how: 'Find Top 10 answers in any category',
    unit: 'answer',
    targets: [50, 250, 750, 2500, 5000],
  }),
  medal({
    id: 'six-for-six',
    name: 'Six for six',
    how: 'Score on all six questions in a round',
    unit: 'round',
    targets: [3, 10, 25, 50, 100],
  }),
  medal({
    id: 'dailies',
    name: 'Dailies',
    how: 'Play the Daily, on any days',
    unit: 'day',
    targets: [10, 50, 150, 365, 730],
  }),
  medal({
    id: 'league-wins',
    name: 'League wins',
    how: 'Finish first in a league of 3 or more',
    unit: 'win',
    targets: [2, 5, 10, 20, 40],
  }),
  category('geography', 'Geography guru', 'geography'),
  category('science', 'Science specialist', 'science'),
  category('history', 'History buff', 'history'),
  category('film', 'Film fanatic', 'film'),
  category('sport', 'Sporting genius', 'sport'),
  category('music', 'Music maestro', 'music'),
  category('literature', 'Literary legend', 'literature'),
  category('television', 'Television expert', 'television'),
  category('food-drink', 'Foodie', 'food and drink'),
  category('nature', 'Nature expert', 'nature'),
  category('art', 'Art aficionado', 'art'),
  category('technology', 'Tech titan', 'technology'),
  category('business-economics', 'Business brain', 'business and economics'),
]
export type Medal = (typeof MEDALS)[number]
export type MedalId = Medal['id']

/**
 * A question counts towards its category again only after this long. A small category can be played through in a few
 * Unlimited rounds, and from then on answered from memory.
 */
export const MEDAL_REPEAT_MS = 30 * 86_400_000

/** How a tier is stored and sent, beside the achievement ids. */
export const medalAwardId = (id: MedalId, tier: MedalTier): string => `medal-${id}-${tier}`

const AWARDS = new Map<string, { medal: Medal; tier: MedalTier }>(
  MEDALS.flatMap((m) =>
    MEDAL_TIERS.map((tier) => [medalAwardId(m.id, tier), { medal: m, tier }] as const),
  ),
)
/** Undefined for an achievement, and for a medal this build doesn't know. */
export const medalAwardOf = (awardId: string) => AWARDS.get(awardId)

/** The next tier and what it takes; null once every tier is earned. */
export function nextMedalTier(m: Medal, tier: MedalTier | null) {
  const next = tier === null ? 0 : MEDAL_TIERS.indexOf(tier) + 1
  const target = m.targets[next]
  return target === undefined ? null : { tier: MEDAL_TIERS[next] as MedalTier, target }
}

export interface MedalCount {
  id: MedalId
  count: number
}

/** `leagueWins`: when each won league week was final. Every medal's count, and each tier earned (by `medalAwardId`) with the finish time of the round that earned it. */
export function medalsFrom(
  plays: readonly FinishedPlay[],
  leagueWins: readonly number[] = [],
): {
  counts: MedalCount[]
  earned: Map<string, number>
} {
  const counts = new Map<MedalId, number>(MEDALS.map((m) => [m.id, 0]))
  const earned = new Map<string, number>()
  const byId = new Map<string, Medal>(MEDALS.map((m) => [m.id, m]))
  const days = new Set<string>()
  const lastCounted = new Map<string, number>()

  const add = (id: string, by: number, at: number) => {
    const m = byId.get(id)
    if (!m || by === 0) return
    const before = counts.get(m.id) ?? 0
    const after = before + by
    counts.set(m.id, after)
    m.targets.forEach((target, i) => {
      if (before < target && after >= target)
        earned.set(medalAwardId(m.id, MEDAL_TIERS[i] as MedalTier), at)
    })
  }

  const rounds = plays
    .filter((p) => p.timing === 'timed')
    .toSorted((a, b) => a.finishedAt - b.finishedAt)
  for (const { mode, dateKey, finishedAt: at, answers } of rounds) {
    const scoring = answers.filter((a) => a.rank !== null)
    add('top-10-answers', scoring.length, at)
    if (scoring.length === QUESTIONS_PER_ROUND) add('six-for-six', 1, at)
    // As for the achievements, only a Daily played on its day is a day (ADR-0029).
    if (mode === 'daily' && dateKey !== null && !days.has(dateKey)) {
      days.add(dateKey)
      add('dailies', 1, at)
    }
    for (const { questionId, categoryId } of scoring) {
      const last = lastCounted.get(questionId)
      if (last !== undefined && at - last < MEDAL_REPEAT_MS) continue
      lastCounted.set(questionId, at)
      if (byId.get(categoryId)?.category) add(categoryId, 1, at)
    }
  }
  for (const at of leagueWins.toSorted((a, b) => a - b)) add('league-wins', 1, at)
  return { counts: [...counts].map(([id, count]) => ({ id, count })), earned }
}

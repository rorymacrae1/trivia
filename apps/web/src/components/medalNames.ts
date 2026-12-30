import type { Medal, MedalTier } from '@t10/domain'

/** Always with "medal" beside it: the leagues have the same five names. */
export const MEDAL_TIER_NAMES: Record<MedalTier, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
}

/** "1 round", "1,204 answers". */
export const medalCount = (medal: Medal, count: number): string =>
  `${count.toLocaleString('en-GB')} ${medal.unit}${count === 1 ? '' : 's'}`

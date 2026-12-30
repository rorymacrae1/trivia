import { ownedBy, type PlayerOwnedTable } from '../../platform/playerData'
import { playerAchievement } from './tables'

// Public surface of the achievements module (ADR-0045).
export { awardAchievements, awardAfterRound, awardPastPlay, createAchievements } from './service'
export { achievementRoutes } from './routes'

/** Achievements' player-owned table (ADR-0009 §7): exported in full and deleted by cascade from player. */
export const achievementsPlayerData: PlayerOwnedTable[] = [
  ownedBy(playerAchievement, playerAchievement.playerId),
]

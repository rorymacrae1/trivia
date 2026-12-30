import { ownedBy, type PlayerOwnedTable } from '../../platform/playerData'
import { playerAchievement, playerShownMedals } from './tables'

// Public surface of the achievements module (ADR-0045).
export {
  awardAchievements,
  awardAfterRound,
  awardPastPlay,
  createAchievements,
  shownMedalsOf,
} from './service'
export { achievementRoutes } from './routes'

/** Achievements' player-owned tables (ADR-0009 §7): exported in full and deleted by cascade from player. */
export const achievementsPlayerData: PlayerOwnedTable[] = [
  ownedBy(playerAchievement, playerAchievement.playerId),
  ownedBy(playerShownMedals, playerShownMedals.playerId),
]

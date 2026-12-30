import { ownedBy, type PlayerOwnedTable } from '../../platform/playerData'
import { dailyProgress, playerStreak } from './tables'

// Public surface of the progress module (ADR-0008 §2).
export {
  createProgress,
  dailyProgressFinaliser,
  reconcileScoreBuckets,
  reconcileStreaks,
  type Progress,
} from './service'
export { progressRoutes } from './routes'
// Read by the leagues module: weekly points are the Daily scores (ADR-0019 §1).
export { dailyProgress } from './tables'

/** Progress's player-owned tables (ADR-0009 §7): exported in full and deleted by cascade from player. */
export const progressPlayerData: PlayerOwnedTable[] = [
  ownedBy(dailyProgress, dailyProgress.playerId),
  ownedBy(playerStreak, playerStreak.playerId),
]

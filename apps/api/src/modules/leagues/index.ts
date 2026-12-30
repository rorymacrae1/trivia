import { ownedBy, type PlayerOwnedTable } from '../../platform/playerData'
import { leagueMember, leaguePlayer, leagueWin, privateLeagueMember } from './tables'

// Public surface of the leagues module (ADR-0019).
export { createLeagues, placeAfterRound, settleLeagues, type Leagues } from './service'
export { decideReview, heldWeeks } from './review'
export { leagueResults } from './results'
export { leagueRoutes } from './routes'
export { createPrivateLeagues, deleteEmptyPrivateLeagues } from './privateLeagues'
export { privateLeagueRoutes } from './privateLeagueRoutes'

/** Leagues' player-owned tables (ADR-0009 §7). Weeks and groups hold no player reference. */
export const leaguesPlayerData: PlayerOwnedTable[] = [
  ownedBy(leaguePlayer, leaguePlayer.playerId),
  ownedBy(leagueMember, leagueMember.playerId),
  ownedBy(leagueWin, leagueWin.playerId),
  ownedBy(privateLeagueMember, privateLeagueMember.playerId),
]

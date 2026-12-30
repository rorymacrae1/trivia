import { ownedBy, type PlayerOwnedTable } from '../../platform/playerData'
import { account, nameReport, player, playerProfile, playerSession } from './tables'

export { createIdentity, SESSION_COOKIE, type Identity, type SessionContext } from './service'
export { isMadeUpName, isNameDisallowed } from './namePolicy'
export { identityRoutes } from './routes'
export { createAppleSignIn } from './apple'
export { createFacebookSignIn } from './facebook'
export { createEmailCodes } from './emailCode'
export { createGoogleSignIn } from './google'
export { signInRoutes } from './signInRoutes'
export { player, playerProfile } from './tables'
export {
  deleteExpiredSessions,
  deleteInactiveGuests,
  deleteOldEmailCodes,
  type RetentionPolicy,
  type RetentionResult,
} from './retention'

/** Identity's player-owned tables. Token hashes are credentials, not the player's data, so they are not exported. */
export const identityPlayerData: PlayerOwnedTable[] = [
  ownedBy(player, player.id),
  ownedBy(playerProfile, playerProfile.playerId),
  ownedBy(playerSession, playerSession.playerId, { omit: ['token_hash'] }),
  ownedBy(account, account.playerId),
  ownedBy(nameReport, nameReport.playerId),
]

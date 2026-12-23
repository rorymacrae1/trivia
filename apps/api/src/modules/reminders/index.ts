import { ownedBy, type PlayerOwnedTable } from '../../platform/playerData'
import { pushSubscription } from './tables'

// Public surface of the reminders module (ADR-0028).
export {
  createReminders,
  isPushEndpoint,
  sendDueReminders,
  type PushSend,
  type Reminders,
} from './service'
export { webPushSender, type Vapid } from './sender'
export { reminderRoutes } from './routes'

/** Reminders' player-owned table (ADR-0009 §7): exported in full and deleted by cascade from player. */
export const remindersPlayerData: PlayerOwnedTable[] = [
  ownedBy(pushSubscription, pushSubscription.playerId),
]

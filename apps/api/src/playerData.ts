import type { PlayerOwnedTable } from './platform/playerData'
import { achievementsPlayerData } from './modules/achievements'
import { identityPlayerData } from './modules/identity'
import { leaguesPlayerData } from './modules/leagues'
import { progressPlayerData } from './modules/progress'
import { remindersPlayerData } from './modules/reminders'
import { roundsPlayerData } from './modules/rounds'

/**
 * Registry of every player-owned table (ADR-0009 §7). A module adding a table that references `player`
 * (directly or through another owned table) must add it here; the fitness tests fail until it does.
 */
export const PLAYER_DATA: readonly PlayerOwnedTable[] = [
  ...identityPlayerData,
  ...roundsPlayerData,
  ...progressPlayerData,
  ...leaguesPlayerData,
  ...remindersPlayerData,
  ...achievementsPlayerData,
]

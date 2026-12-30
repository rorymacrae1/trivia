import { ownedBy, ownedVia, type PlayerOwnedTable } from '../../platform/playerData'
import { dailyAttempt, round, roundAction, roundAnswer, roundQuestion } from './tables'

export {
  createRounds,
  type DailyAttempt,
  type FinishedRound,
  type RoundFinaliser,
  type Rounds,
} from './service'
export { roundHistoryRoutes, roundsRoutes } from './routes'
export { createRoundHistory, type FinishedResults, type RoundHistory } from './history'
export { describeFinishedRound, type RoundFinishedEvent } from './events'
export { finishedPlays } from './plays'
export { answerTallies, type AnswerTally } from './tallies'
// Referenced by other modules' foreign keys (progress).
export { round } from './tables'

const viaRound = { table: round, key: round.id, owner: round.playerId }

/** Rounds' player-owned tables (ADR-0009 §7): exported in full and deleted by cascade from player. */
export const roundsPlayerData: PlayerOwnedTable[] = [
  ownedBy(round, round.playerId),
  ownedVia(roundQuestion, roundQuestion.roundId, viaRound),
  ownedVia(roundAnswer, roundAnswer.roundId, viaRound),
  ownedVia(roundAction, roundAction.roundId, viaRound),
  ownedBy(dailyAttempt, dailyAttempt.playerId),
]

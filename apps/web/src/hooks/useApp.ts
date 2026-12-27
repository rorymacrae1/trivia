import { createContext, useContext } from 'react'
import type { Clock } from '@t10/domain'
import { runBotCheck } from '../data/api/botCheck'
import { ApiClient } from '../data/api/client'
import { createApi } from '../data/api/endpoints'
import { LocalProgressRepository } from '../data/repositories/local'
import { LocalQuestionRepository } from '../data/repositories/localQuestions'
import type { ProgressRepository } from '../data/repositories/types'
import { DATA_SOURCE } from '../data/source'
import { ApiViews } from '../data/views/api'
import { LocalViews } from '../data/views/local'
import type { PlayerViews } from '../data/views/types'
import { connection } from '../lib/connection'
import { ApiHistoryImport, noHistoryImport, type HistoryImport } from './historyImport'
import { ApiRounds } from './rounds/api'
import { LocalRounds } from './rounds/local'
import type { RoundGateway } from './rounds/types'

export interface AppServices {
  /** Local storage: settings in both modes; the active round, history and Daily progress in local mode. */
  progress: ProgressRepository
  /** What the screens read: local storage or the API, by `DATA_SOURCE` (plan M5f). */
  views: PlayerViews
  /** Starting and playing rounds: the local reducer or the server. */
  rounds: RoundGateway
  /** ADR-0009 §6: the one-time offer to bring local history to the server (API mode only). */
  historyImport: HistoryImport
  /** In API mode, the server's clock (local clock + measured offset), so timers match its deadlines. */
  clock: Clock
}

function apiServices(): AppServices {
  const api = createApi(new ApiClient({ botCheck: runBotCheck, onNoAnswer: connection.suspect }))
  const progress = new LocalProgressRepository()
  return {
    progress,
    views: new ApiViews(api),
    rounds: new ApiRounds(api),
    historyImport: new ApiHistoryImport(api, progress, api.clock),
    clock: api.clock,
  }
}

function localServices(): AppServices {
  const questions = new LocalQuestionRepository()
  const progress = new LocalProgressRepository()
  const clock: Clock = { now: () => Date.now() }
  return {
    progress,
    views: new LocalViews(questions, progress),
    rounds: new LocalRounds({ questions, progress, clock }),
    historyImport: noHistoryImport,
    clock,
  }
}

/** One side or the other: `DATA_SOURCE` is a build-time constant, so the unused side leaves the bundle. */
export const defaultServices: AppServices = DATA_SOURCE === 'api' ? apiServices() : localServices()

/** Repositories and the clock are injected here so tests can swap them. */
export const AppContext = createContext<AppServices>(defaultServices)

export function useApp(): AppServices {
  return useContext(AppContext)
}

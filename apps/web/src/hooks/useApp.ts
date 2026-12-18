import { createContext, useContext } from 'react'
import type { Clock } from '@t10/domain'
import { createApi } from '../data/api/endpoints'
import { LocalProgressRepository, LocalQuestionRepository } from '../data/repositories/local'
import type { ProgressRepository, QuestionRepository } from '../data/repositories/types'
import { DATA_SOURCE } from '../data/source'
import { ApiViews } from '../data/views/api'
import { LocalViews } from '../data/views/local'
import type { PlayerViews } from '../data/views/types'
import { ApiRounds } from './rounds/api'
import { LocalRounds } from './rounds/local'
import type { RoundGateway } from './rounds/types'

export interface AppServices {
  questions: QuestionRepository
  progress: ProgressRepository
  /** What the screens read: local storage or the API, by `DATA_SOURCE` (plan M5f). */
  views: PlayerViews
  /** Starting and playing rounds: the local reducer or the server. */
  rounds: RoundGateway
  /** In API mode, the server's clock (local clock + measured offset), so timers match its deadlines. */
  clock: Clock
}

function createServices(): AppServices {
  const questions = new LocalQuestionRepository()
  const progress = new LocalProgressRepository()
  if (DATA_SOURCE === 'api') {
    const api = createApi()
    return {
      questions,
      progress,
      views: new ApiViews(api),
      rounds: new ApiRounds(api),
      clock: api.clock,
    }
  }
  const clock: Clock = { now: () => Date.now() }
  return {
    questions,
    progress,
    views: new LocalViews(questions, progress),
    rounds: new LocalRounds({ questions, progress, clock }),
    clock,
  }
}

export const defaultServices: AppServices = createServices()

/** Repositories and the clock are injected here so tests and a future API can swap them. */
export const AppContext = createContext<AppServices>(defaultServices)

export function useApp(): AppServices {
  return useContext(AppContext)
}

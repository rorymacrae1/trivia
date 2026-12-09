import { createContext, useContext } from 'react'
import type { Clock } from '@t10/domain'
import { LocalProgressRepository, LocalQuestionRepository } from '../data/repositories/local'
import type { ProgressRepository, QuestionRepository } from '../data/repositories/types'

export interface AppServices {
  questions: QuestionRepository
  progress: ProgressRepository
  clock: Clock
}

export const defaultServices: AppServices = {
  questions: new LocalQuestionRepository(),
  progress: new LocalProgressRepository(),
  clock: { now: () => Date.now() },
}

/** Repositories and the clock are injected here so tests and a future API can swap them. */
export const AppContext = createContext<AppServices>(defaultServices)

export function useApp(): AppServices {
  return useContext(AppContext)
}

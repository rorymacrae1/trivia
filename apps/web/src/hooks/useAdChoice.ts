import { useSyncExternalStore } from 'react'
import { adChoice } from '../lib/ads'

/** What the player said about adverts, kept up to date wherever it is shown. */
export const useAdChoice = () => useSyncExternalStore(adChoice.subscribe, adChoice.get)

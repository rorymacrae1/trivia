import { useSyncExternalStore } from 'react'
import { connection } from '../lib/connection'

/** False while the game can't be reached: no network, or a network with no internet behind it. */
export function useOnline(): boolean {
  return useSyncExternalStore(connection.subscribe, connection.online)
}

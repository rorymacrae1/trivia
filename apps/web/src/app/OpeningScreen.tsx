import { useCallback, useState, useSyncExternalStore } from 'react'
import { Opening } from '../components/Opening'
import { router } from './router'

const subscribe = (onChange: () => void) => router.subscribe(onChange)
const isLoaded = () => router.state.initialized

/** Plays the opening animation over the first screen, and stays until that screen's code has loaded. */
export function OpeningScreen({ play }: { play: boolean }) {
  const [done, setDone] = useState(false)
  const ready = useSyncExternalStore(subscribe, isLoaded)
  const onDone = useCallback(() => setDone(true), [])
  return play && !done ? <Opening ready={ready} onDone={onDone} /> : null
}

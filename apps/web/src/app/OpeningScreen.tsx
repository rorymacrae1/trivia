import { useCallback, useState, useSyncExternalStore } from 'react'
import { Opening, type OpeningName } from '../components/Opening'
import { router } from './router'

const subscribe = (onChange: () => void) => router.subscribe(onChange)
const isLoaded = () => router.state.initialized

/** Plays `scene` over the first screen, and stays until that screen's code has loaded. */
export function OpeningScreen({ scene }: { scene: OpeningName | null }) {
  const [done, setDone] = useState(false)
  const ready = useSyncExternalStore(subscribe, isLoaded)
  const onDone = useCallback(() => setDone(true), [])
  return scene && !done ? <Opening scene={scene} ready={ready} onDone={onDone} /> : null
}

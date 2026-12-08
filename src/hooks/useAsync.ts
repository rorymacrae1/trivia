import { useEffect, useRef, useState } from 'react'

export interface AsyncState<T> {
  data: T | undefined
  error: unknown
  reload: () => void
}

/** Runs `load` whenever `loadKey` changes or `reload()` is called. `data` is undefined while loading. */
export function useAsync<T>(load: () => Promise<T>, loadKey: string): AsyncState<T> {
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown }>({ key: '' })
  const [nonce, setNonce] = useState(0)
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    let cancelled = false
    const key = `${loadKey}#${nonce}`
    loadRef.current().then(
      (data) => {
        if (!cancelled) setState({ key, data })
      },
      (error: unknown) => {
        if (!cancelled) setState({ key, error })
      },
    )
    return () => {
      cancelled = true
    }
  }, [loadKey, nonce])

  const current = state.key === `${loadKey}#${nonce}`
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    reload: () => setNonce((n) => n + 1),
  }
}

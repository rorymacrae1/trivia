import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAsync } from './useAsync'

let network = true
beforeEach(() => {
  network = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => network)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!network) throw new TypeError('Failed to fetch')
      return new Response(null)
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const say = (type: 'online' | 'offline') =>
  act(async () => {
    network = type === 'online'
    window.dispatchEvent(new Event(type))
    await Promise.resolve()
  })
const reconnect = async () => {
  await say('offline')
  await say('online')
}

describe('useAsync when the connection returns', () => {
  it('loads again what had failed', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('stats')
    const { result } = renderHook(() => useAsync(load, 'k'))
    await waitFor(() => expect(result.current.error).toBeDefined())
    await reconnect()
    await waitFor(() => expect(result.current.data).toBe('stats'))
    expect(result.current.error).toBeUndefined()
  })

  it('leaves alone what had loaded', async () => {
    const load = vi.fn().mockResolvedValue('stats')
    const { result } = renderHook(() => useAsync(load, 'k'))
    await waitFor(() => expect(result.current.data).toBe('stats'))
    await reconnect()
    expect(load).toHaveBeenCalledOnce()
  })
})

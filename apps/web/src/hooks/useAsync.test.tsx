import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAsync } from './useAsync'

afterEach(cleanup)

const reconnect = () => act(async () => void window.dispatchEvent(new Event('online')))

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

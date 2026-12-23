import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LocalProgressRepository } from '../data/repositories/local'
import { useFlameLighting } from './useFlameLighting'

const progress = new LocalProgressRepository()
const settled = async (day: string | null) => {
  const { result } = renderHook(() => useFlameLighting(progress, day), { wrapper: StrictMode })
  if (day !== null) await waitFor(() => expect(result.current).toBeDefined())
  const now = result.current
  cleanup()
  return now
}

beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

describe('useFlameLighting', () => {
  it('lights once a day', async () => {
    expect(await settled('2026-12-23')).toBe(true)
    expect(await settled('2026-12-23')).toBe(false)
    expect(await settled('2026-12-24')).toBe(true)
  })
  it('has nothing to light before a Daily is finished', async () => {
    expect(await settled(null)).toBeUndefined()
    expect(await progress.getFlameLitOn()).toBeNull()
  })
})

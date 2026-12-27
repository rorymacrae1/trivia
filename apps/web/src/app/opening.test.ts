import { beforeEach, describe, expect, it, vi } from 'vitest'
import { takeOpening } from './opening'

const reducedMotion = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches }) as MediaQueryList)

beforeEach(() => {
  sessionStorage.clear()
  reducedMotion(false)
  return () => vi.unstubAllGlobals()
})

describe('takeOpening', () => {
  it('plays once per opening, not on a reload', () => {
    expect(takeOpening('/')).toBe(true)
    expect(takeOpening('/')).toBe(false)
  })

  it.each([
    ['/play/daily-easy', false],
    ['/play/daily-easy/intro', true],
    ['/play/daily-easy/results', true],
  ])('never covers a round, whose clock may be running: %s', (path, plays) => {
    expect(takeOpening(path)).toBe(plays)
  })

  it('stays away from players who asked for less motion', () => {
    reducedMotion(true)
    expect(takeOpening('/')).toBe(false)
  })
})

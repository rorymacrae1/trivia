import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OPENINGS } from '../components/Opening'
import { chooseOpening } from './opening'

/** A new tab, or the installed app started again: what the player saw is kept, the session is not. */
const openAgain = (path = '/') => {
  sessionStorage.clear()
  return chooseOpening(path)
}
const reducedMotion = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches }) as MediaQueryList)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  reducedMotion(false)
  return () => vi.unstubAllGlobals()
})

describe('chooseOpening', () => {
  it('plays every animation in turn, then starts again', () => {
    const seen = OPENINGS.map(() => openAgain())
    expect(seen).toEqual([...OPENINGS])
    expect(openAgain()).toBe(OPENINGS[0])
  })

  it('plays once per opening, not on a reload', () => {
    expect(chooseOpening('/')).toBe(OPENINGS[0])
    expect(chooseOpening('/')).toBeNull()
  })

  it('never covers a round, whose clock may be running, but may cover its intro and results', () => {
    expect(openAgain('/play/daily-easy')).toBeNull()
    expect(openAgain('/play/daily-easy/intro')).not.toBeNull()
    expect(openAgain('/play/daily-easy/results')).not.toBeNull()
  })

  it('stays away from players who asked for less motion', () => {
    reducedMotion(true)
    expect(openAgain()).toBeNull()
  })

  it('starts over when the last one is a name it no longer has', () => {
    localStorage.setItem('t10:v1:opening', JSON.stringify({ v: 1, data: 'retired' }))
    expect(openAgain()).toBe(OPENINGS[0])
  })
})

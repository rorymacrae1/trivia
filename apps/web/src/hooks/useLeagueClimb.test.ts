import { describe, expect, it } from 'vitest'
import { climbedFrom } from './useLeagueClimb'

const now = { week: '2026-12-21', tier: 'silver', username: 'Me', rank: 4 }

describe('climbedFrom', () => {
  it('gives the old place when the new one is better', () => {
    expect(climbedFrom({ ...now, rank: 9 }, now)).toBe(9)
  })
  it('is nothing for the same or a worse place, or a first look', () => {
    expect(climbedFrom(now, now)).toBeNull()
    expect(climbedFrom({ ...now, rank: 2 }, now)).toBeNull()
    expect(climbedFrom(null, now)).toBeNull()
  })
  it.each([{ week: '2026-12-14' }, { tier: 'bronze' }, { username: 'Someone' }])(
    'does not compare across %o',
    (other) => {
      expect(climbedFrom({ ...now, rank: 9, ...other }, now)).toBeNull()
    },
  )
})

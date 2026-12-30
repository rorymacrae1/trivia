import { describe, expect, it } from 'vitest'
import {
  isLeagueWin,
  leagueAchievements,
  type AchievementId,
  type LeagueOutcome,
  type LeagueTier,
  type LeagueWeekResult,
} from '@t10/domain'

type Week = LeagueOutcome | 'uncounted'
/** Weeks one after another, each final at 1, 2, 3… */
const weeks = (of: Week[], tier: LeagueTier = 'silver') =>
  of.map((o, i): LeagueWeekResult => ({
    week: `2027-01-${String(4 + i).padStart(2, '0')}`,
    finalAt: i + 1,
    tier,
    outcome: o === 'uncounted' ? 'stayed' : o,
    uncounted: o === 'uncounted',
  }))
const when = (id: AchievementId, ...of: Week[]) =>
  leagueAchievements(weeks(of).toReversed(), []).get(id)
const up = 'promoted'
const down = 'relegated'
const same = 'stayed'

describe('leagueAchievements (ADR-0048 §7)', () => {
  it('nothing before the first final week', () => {
    expect(leagueAchievements([], []).size).toBe(0)
  })

  it('The challenger: the first week that counts', () => {
    expect(when('the-challenger', 'uncounted')).toBeUndefined()
    expect(when('the-challenger', 'uncounted', same, same)).toBe(2)
  })

  it('Rising star: three rises in a row, whatever order the weeks come in', () => {
    expect(when('rising-star', up, up)).toBeUndefined()
    expect(when('rising-star', up, up, same, up)).toBeUndefined()
    expect(when('rising-star', up, up, 'uncounted', up)).toBeUndefined()
    expect(when('rising-star', same, up, up, up, up)).toBe(4)
  })

  it('Comeback: up at any time after going down', () => {
    expect(when('comeback', up, down)).toBeUndefined()
    expect(when('comeback', down, same, up)).toBe(3)
  })

  it('Tengle champion: going up from Platinum', () => {
    const has = (tier: LeagueTier) =>
      leagueAchievements(weeks([up], tier), []).has('tengle-champion')
    expect(has('gold')).toBe(false)
    expect(has('platinum')).toBe(true)
  })

  it('League legend: the first win, also after leaving took the weeks away', () => {
    expect([...leagueAchievements([], [7, 3])]).toEqual([['league-legend', 3]])
  })
})

describe('isLeagueWin', () => {
  it.each([
    [{ rank: 1, points: 10, size: 3 }, true],
    [{ rank: 2, points: 10, size: 3 }, false],
    [{ rank: 1, points: 0, size: 3 }, false],
    [{ rank: 1, points: 10, size: 2 }, false],
  ])('%j: %s', (r, won) => expect(isLeagueWin(r)).toBe(won))
})

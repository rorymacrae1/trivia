import { describe, expect, it } from 'vitest'
import {
  buildChallengeText,
  challengePath,
  challengeStanding,
  isChallengeOpen,
  levelList,
  parseChallenge,
} from '@t10/domain'

describe('challenge links (ADR-0036)', () => {
  it.each([
    [{ easy: 34 }, 'e34'],
    [{ easy: 34, hard: 0 }, 'e34h0'],
    [{ easy: 60, medium: 21, hard: 7 }, 'e60m21h7'],
  ])('%o travels as %s', (scores, code) => {
    const challenge = { dateKey: '2026-12-27', scores }
    expect(challengePath(challenge)).toBe(`/beat/2026-12-27/${code}`)
    expect(parseChallenge('2026-12-27', code)).toEqual(challenge)
  })

  it.each([
    ['2026-12-27', ''],
    ['2026-12-27', 'e61'],
    ['2026-12-27', 'm21e34'],
    ['2026-12-27', 'e34x'],
    ['2026-12-27', 'e-1'],
    ['2026-12-27', 'e'],
    ['2026-02-30', 'e34'],
    ['today', 'e34'],
  ])('refuses %s / %s', (date, code) => {
    expect(parseChallenge(date, code)).toBeNull()
  })

  it('is open on the day and for the 3 days of catch-up', () => {
    const open = (date: string) => isChallengeOpen(date, '2026-12-27')
    expect(['2026-12-27', '2026-12-26', '2026-12-24'].map(open)).toEqual([true, true, true])
    expect(['2026-12-23', '2026-12-28'].map(open)).toEqual([false, false])
  })

  it('compares only the levels both have finished', () => {
    const challenge = { dateKey: '2026-12-27', scores: { easy: 34, hard: 10 } }
    expect(challengeStanding(challenge, { easy: 40, medium: 60 })).toEqual({
      friend: 34,
      you: 40,
      max: 60,
      left: ['hard'],
    })
    expect(challengeStanding(challenge, {}).left).toEqual(['easy', 'hard'])
    expect(challengeStanding(challenge, { easy: 0, hard: 0 })).toMatchObject({ you: 0, left: [] })
  })

  it('sends the total, the levels, the date and the link', () => {
    const text = buildChallengeText(
      { dateKey: '2026-12-27', scores: { easy: 34, medium: 21 } },
      'https://t.app',
    )
    expect(text).toBe(
      [
        'Beat my score on Tengle: 55 points',
        'Daily · Easy and Medium · 27 Dec 2026',
        'You get the same questions, one attempt each.',
        '',
        'https://t.app/beat/2026-12-27/e34m21',
      ].join('\n'),
    )
  })

  it('lists levels in words', () => {
    expect(levelList(['easy'])).toBe('Easy')
    expect(levelList(['easy', 'medium', 'hard'])).toBe('Easy, Medium and Hard')
  })
})

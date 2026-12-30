import { describe, expect, it } from 'vitest'
import { drawScorecard, parseScorecard, scorecardLink, scorecardPath } from '@t10/domain'
import { makeResult } from './fixtures'

const PATH = '/beat/2026-12-08/e23m27h15/4108t0t069207x07t500'
const LEVELS = [
  { difficulty: 'easy' as const, score: 23, points: [4, 1, 0, 8, 10, 0] },
  { difficulty: 'medium' as const, score: 27, points: [10, 0, 6, 9, 2, 0] },
  { difficulty: 'hard' as const, score: 15, points: [7, -7, 10, 5, 0, 0] },
]
const parse = (path: string) => {
  const [, , date = '', scores = '', points = ''] = path.split('/')
  return parseScorecard(date, scores, points)
}

describe('Scorecard links (ADR-0043)', () => {
  it('carry every score and point there and back, whatever order the levels come in', () => {
    expect(scorecardPath('2026-12-08', [...LEVELS].reverse())).toBe(PATH)
    expect(parse(PATH)).toMatchObject({ total: 65, levels: LEVELS })
  })

  it.each([
    ['no points', '/beat/2026-12-08/e23'],
    ['too few points', '/beat/2026-12-08/e23/4108t'],
    ['too many points', '/beat/2026-12-08/e23/4108t00'],
    ['half a loss', '/beat/2026-12-08/e23/4108x7'],
    ['markup', '/beat/2026-12-08/e23/<b>000'],
    ['an impossible score', '/beat/2026-12-08/e61/4108t0'],
    ['a date that is not one', '/beat/2026-13-08/e23/4108t0'],
  ])('are refused with %s', (_, path) => {
    expect(parse(path)).toBeNull()
  })

  it('exist only while someone could take the challenge up', () => {
    const result = makeResult(['hit', 'none', 'hit'], { mode: 'daily', dateKey: '2026-12-08' })
    const rounds = [
      { difficulty: 'medium' as const, result },
      { difficulty: 'hard' as const, result: null },
    ]
    expect(scorecardLink('2026-12-08', rounds, '2026-12-08')).toBe('/beat/2026-12-08/m10/505000')
    expect(scorecardLink('2026-12-08', rounds, '2026-12-11')).not.toBeNull()
    expect(scorecardLink('2026-12-08', rounds, '2026-12-12')).toBeNull()
    expect(scorecardLink(undefined, rounds, '2026-12-08')).toBeNull()
    const zero = [{ difficulty: 'easy' as const, result: makeResult(['none']) }]
    expect(scorecardLink('2026-12-08', zero, '2026-12-08')).toBeNull()
  })

  it('show a miss that took the points on Hard as 0, in a colour no other tile has', () => {
    const card = { date: '8 Dec 2026', total: 15, notes: [], levels: LEVELS.slice(2) }
    const zeros = drawScorecard(card, 'tall').shapes.flatMap((s) =>
      s.kind === 'text' && s.text === '0' ? [s.fill] : [],
    )
    expect(new Set(zeros).size).toBe(2)
    expect(JSON.stringify(drawScorecard(card, 'tall'))).not.toMatch(/[−-]7/)
  })

  it.each(['tall', 'wide'] as const)('fit everything on the %s card', (shape) => {
    for (const levels of [LEVELS, LEVELS.slice(0, 1)]) {
      const card = { date: '8 Dec 2026', total: 180, notes: [], levels }
      const { width, height, shapes } = drawScorecard(card, shape)
      for (const s of shapes) {
        expect(s.x).toBeGreaterThanOrEqual(0)
        expect(s.y).toBeGreaterThanOrEqual(0)
        expect(s.x + (s.kind === 'rect' ? s.width : 0)).toBeLessThanOrEqual(width)
        expect(s.y + (s.kind === 'rect' ? s.height : 0)).toBeLessThanOrEqual(height)
      }
    }
  })
})

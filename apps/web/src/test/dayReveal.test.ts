import { describe, expect, it } from 'vitest'
import { revealPicks } from '@t10/domain'

describe('revealPicks (ADR-0026)', () => {
  it.each([
    {
      name: 'the most and the fewest found, as rounded shares',
      players: 60,
      hits: [
        [1, 40],
        [2, 9],
        [3, 30],
        [4, 1],
        [5, 2],
        [6, 3],
        [7, 5],
        [8, 6],
        [9, 7],
        [10, 8],
      ],
      most: { rank: 1, count: 40, percent: 67 },
      least: { rank: 4, count: 1, percent: 2 },
    },
    {
      name: 'a rank nobody found is the least found; a tie goes to the higher place',
      players: 10,
      hits: [
        [2, 5],
        [5, 5],
      ],
      most: { rank: 2, count: 5, percent: 50 },
      least: { rank: 1, count: 0, percent: 0 },
    },
    {
      name: 'nothing found at all: no most found',
      players: 10,
      hits: [],
      most: null,
      least: { rank: 1, count: 0, percent: 0 },
    },
  ])('$name', ({ players, hits, most, least }) => {
    const map = new Map(hits as [number, number][])
    expect(revealPicks(players, map)).toEqual({ most, least })
  })
})

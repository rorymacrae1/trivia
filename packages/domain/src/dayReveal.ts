/**
 * The day reveal (ADR-0026): from how many of a Daily's players found each Top 10 rank, the answer most found and the
 * one fewest found. Ties go to the higher-placed answer (#1 before #2), so the pick never depends on read order.
 */
export interface RevealPickOf {
  rank: number
  count: number
  percent: number
}

const percentOf = (count: number, players: number) =>
  players > 0 ? Math.round((count / players) * 100) : 0

export function revealPicks(
  players: number,
  hits: ReadonlyMap<number, number>,
  ranks: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
): { most: RevealPickOf | null; least: RevealPickOf } {
  const all = ranks.map((rank) => {
    const count = hits.get(rank) ?? 0
    return { rank, count, percent: percentOf(count, players) }
  })
  const byMost = [...all].sort((a, b) => b.count - a.count || a.rank - b.rank)
  const byLeast = [...all].sort((a, b) => a.count - b.count || a.rank - b.rank)
  const top = byMost[0]
  const least = byLeast[0] ?? { rank: ranks[0] ?? 1, count: 0, percent: 0 }
  // Nobody found anything: there is no "most found".
  return { most: top && top.count > 0 ? top : null, least }
}

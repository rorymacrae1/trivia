/** Navigation state that takes a player from a round to its results: the score builds up only then. */
export const JUST_FINISHED = { justFinished: true } as const

export function isJustFinished(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'justFinished' in state
}

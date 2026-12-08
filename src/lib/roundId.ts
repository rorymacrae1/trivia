import type { Difficulty } from '../data/categories'

export interface RoundMeta {
  valid: boolean
  mode: 'daily' | 'unlimited'
  difficulty: Difficulty | 'mixed' | null
  /** Display label of the difficulty, e.g. "Medium" or "Mixed". */
  difficultyLabel: string
  eyebrow: string
  nextDifficulty: Difficulty | null
}

const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const difficultyLabel = (d: Difficulty) => label(d)

export function parseRoundId(id: string): RoundMeta {
  const daily = /^daily-(easy|medium|hard)$/.exec(id)
  if (daily?.[1]) {
    const d = daily[1] as Difficulty
    const next: Difficulty | null = d === 'easy' ? 'medium' : d === 'medium' ? 'hard' : null
    return {
      valid: true,
      mode: 'daily',
      difficulty: d,
      difficultyLabel: label(d),
      eyebrow: `Daily · ${label(d)}`,
      nextDifficulty: next,
    }
  }
  const unl = /^unl-(easy|medium|hard|mixed)$/.exec(id)
  if (unl?.[1]) {
    return {
      valid: true,
      mode: 'unlimited',
      difficulty: unl[1] as Difficulty | 'mixed',
      difficultyLabel: label(unl[1]),
      eyebrow: `Unlimited · ${label(unl[1])}`,
      nextDifficulty: null,
    }
  }
  return {
    valid: false,
    mode: 'unlimited',
    difficulty: null,
    difficultyLabel: '',
    eyebrow: '',
    nextDifficulty: null,
  }
}

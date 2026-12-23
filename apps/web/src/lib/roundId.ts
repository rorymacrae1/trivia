import { isDateKey, type RoundMode } from '@t10/domain'
import type { Difficulty } from '../data/categories'
import { formatDate } from './format'

export interface RoundMeta {
  valid: boolean
  mode: RoundMode
  /** The past Daily a catch-up round plays (ADR-0029); null otherwise. */
  catchUpDate: string | null
  difficulty: Difficulty | 'mixed' | null
  /** Display label of the difficulty, e.g. "Medium" or "Mixed". */
  difficultyLabel: string
  eyebrow: string
  nextDifficulty: Difficulty | null
}

const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const difficultyLabel = (d: Difficulty) => label(d)

/** Route round id of a past Daily's level, e.g. `catchup-2026-12-20-easy` (ADR-0029). */
export const catchUpRouteId = (dateKey: string, d: string) => `catchup-${dateKey}-${d}`

export function parseRoundId(id: string): RoundMeta {
  const daily = /^daily-(easy|medium|hard)$/.exec(id)
  if (daily?.[1]) {
    const d = daily[1] as Difficulty
    const next: Difficulty | null = d === 'easy' ? 'medium' : d === 'medium' ? 'hard' : null
    return {
      valid: true,
      mode: 'daily',
      catchUpDate: null,
      difficulty: d,
      difficultyLabel: label(d),
      eyebrow: `Daily · ${label(d)}`,
      nextDifficulty: next,
    }
  }
  const late = /^catchup-(\d{4}-\d{2}-\d{2})-(easy|medium|hard)$/.exec(id)
  if (late?.[1] && late[2] && isDateKey(late[1])) {
    return {
      valid: true,
      mode: 'catchup',
      catchUpDate: late[1],
      difficulty: late[2] as Difficulty,
      difficultyLabel: label(late[2]),
      eyebrow: `Catch-up · ${label(late[2])} · ${formatDate(late[1])}`,
      nextDifficulty: null,
    }
  }
  const unl = /^unl-(easy|medium|hard|mixed)$/.exec(id)
  if (unl?.[1]) {
    return {
      valid: true,
      mode: 'unlimited',
      catchUpDate: null,
      difficulty: unl[1] as Difficulty | 'mixed',
      difficultyLabel: label(unl[1]),
      eyebrow: `Unlimited · ${label(unl[1])}`,
      nextDifficulty: null,
    }
  }
  return {
    valid: false,
    mode: 'unlimited',
    catchUpDate: null,
    difficulty: null,
    difficultyLabel: '',
    eyebrow: '',
    nextDifficulty: null,
  }
}

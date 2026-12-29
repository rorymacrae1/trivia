import type { Question } from '../question'
import { COMMON_WORDS, LINK_WORDS } from './commonWords'
import { compactKey, normalize } from './normalize'
import { osaDistance } from './osa'
import { titleOf } from './sharedTitle'

const MIN_WORD = 4

/**
 * The answer a wrong one comes closest to, or null when it is close to none. Much looser than `suggestAnswer`: it
 * finds answers for a person to look at (the weekly "nearly right" list, ADR-0033) and must never be used in a round.
 */
export function closestAnswer(input: string, question: Question): string | null {
  const norm = normalize(input)
  const typed = compactKey(norm)
  const asked = new Set(normalize(question.prompt).split(' '))
  const telling = (name: string) =>
    name
      .split(' ')
      .filter(
        (w) => w.length >= MIN_WORD && !COMMON_WORDS.has(w) && !LINK_WORDS.has(w) && !asked.has(w),
      )
  const words = telling(norm)
  let best: { text: string; score: number } | null = null
  for (const e of [...question.answers, ...question.extraAnswers])
    for (const raw of [e.canonical, titleOf(e.canonical), ...e.aliases]) {
      const key = normalize(raw)
      const name = compactKey(key)
      const longest = Math.max(typed.length, name.length)
      // A third of the letters may be wrong.
      const bound = Math.floor(Math.min(typed.length, name.length) / 3)
      const edits = osaDistance(typed, name, bound)
      const others = telling(key)
      const shared = words.some((w) =>
        others.some((o) => {
          const slips = Math.min(w.length, o.length) < 8 ? 1 : 2
          return osaDistance(w, o, slips) <= slips
        }),
      )
      const whole = typed.length >= MIN_WORD && edits <= bound
      if (!whole && !shared) continue
      const score = whole ? 1 - edits / longest : 0.5
      if (!best || score > best.score) best = { text: e.canonical, score }
    }
  return best?.text ?? null
}

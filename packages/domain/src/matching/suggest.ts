import type { ExtraAnswer, Question, RankedAnswer } from '../question'
import { COMMON_WORDS, LINK_WORDS } from './commonWords'
import { matchAnswer, numericSignature } from './matchAnswer'
import { compactKey, normalize } from './normalize'
import { osaDistance } from './osa'
import { titleOf } from './sharedTitle'

/**
 * What the game says about an answer that nearly fits, before it is scored (ADR-0033). Nothing is locked in:
 * - `near`: it looks like one answer; `text` goes in the box for the player to confirm;
 * - `vague`: it could be more than one thing, so the player is asked for another word.
 */
export type Suggestion = { kind: 'near'; text: string } | { kind: 'vague' }

type Entry = RankedAnswer | ExtraAnswer

/** A lone word has to be at least this long to point to an answer. */
const MIN_WORD = 4
/** A lone word shorter than this has to be spelt right: "London" is not Lyndon. */
const MIN_LONE_MISSPELT = 7
/** The last word may be unfinished from this many letters. */
const MIN_PREFIX = 5
/** Extra words are forgiven while the answer is still most of what was typed: "Mount Everest peak", not "New Mexico" for Mexico. */
const MIN_SHARE = 0.7
/** A whole answer misspelt beyond the scoring matcher's bound: letters per edit allowed. */
const LETTERS_PER_EDIT = 5
const MIN_MISSPELT = 8

const isNumber = (word: string) =>
  /\d/.test(word) || /^([ivx]+|two|three|four|five|six|seven|eight|nine|ten)$/.test(word)
const isCompass = (word: string) => /^(north|south|east|west)(ern)?$/.test(word)
const letters = (words: readonly string[]) => words.reduce((n, w) => n + w.length, 0)
const wordsOf = (norm: string) => norm.split(' ').filter((w) => w && !LINK_WORDS.has(w))

function sameWord(typed: string, word: string, typos = true): boolean {
  if (typed === word) return true
  if (!typos || isNumber(typed) || isNumber(word) || typed[0] !== word[0]) return false
  const shorter = Math.min(typed.length, word.length)
  const bound = shorter < 5 ? 0 : shorter < 9 ? 1 : 2
  return bound > 0 && osaDistance(typed, word, bound) <= bound
}

/** An answer's words, plus neighbours run together, so "spiderman" finds "Spider Man". */
const withPairs = (words: readonly string[]) => [
  ...words,
  ...words.slice(1).map((w, i) => `${words[i] ?? ''}${w}`),
]

/** Every typed word is in this name. The last may be unfinished, except in a one-word name: Niger is not Nigeria. */
function isPartOf(typed: readonly string[], name: readonly string[]): boolean {
  const pool = withPairs(name)
  const lone = typed.length === 1 && (typed[0]?.length ?? 0) < MIN_LONE_MISSPELT
  return typed.every((t, i) => {
    const unfinished = i === typed.length - 1 && t.length >= MIN_PREFIX && name.length > 1
    return pool.some((w) => sameWord(t, w, !lone) || (unfinished && w.startsWith(t)))
  })
}

/** "God of War" for God of War III, "Sudan" for South Sudan: that names something else, so the player has to say it. */
const leavesOutKeyWord = (typed: readonly string[], name: readonly string[]) =>
  (name.some(isNumber) && !typed.some(isNumber)) ||
  name.some((w) => isCompass(w) && !typed.includes(w))

/** The whole name was typed, with everyday words around it that it doesn't have. */
function isWrappedIn(
  typed: readonly string[],
  name: readonly string[],
  common: (word: string) => boolean,
): boolean {
  if (name.length === 0 || name.length >= typed.length) return false
  if (!name.every((w) => typed.some((t) => sameWord(t, w)))) return false
  const spare = typed.filter((t) => !name.some((w) => sameWord(t, w)))
  // "Part 3" or "Melee" names another answer, not a longer way to say this one.
  return (
    !spare.some((w) => isNumber(w) || !common(w)) && letters(name) / letters(typed) >= MIN_SHARE
  )
}

/** One suggestion for the answers that fit: the answer, or the title they share (ADR-0025). */
function oneOf(entries: readonly Entry[]): Suggestion {
  const [first] = entries
  if (!first) return { kind: 'vague' }
  if (entries.length === 1) return { kind: 'near', text: first.canonical }
  const title = titleOf(first.canonical)
  return entries.every(
    (e) => compactKey(normalize(titleOf(e.canonical))) === compactKey(normalize(title)),
  )
    ? { kind: 'near', text: title }
    : { kind: 'vague' }
}

/** Answers this could be a misspelling of, more loosely than scoring allows. */
function misspelt(norm: string, entries: readonly Entry[]): Entry[] {
  if (norm.length < MIN_MISSPELT) return []
  const typed = compactKey(norm)
  const digits = numericSignature(norm)
  return entries.filter((e) =>
    [e.canonical, ...e.aliases].some((raw) => {
      const key = normalize(raw)
      const name = compactKey(key)
      if (typed[0] !== name[0] || numericSignature(key) !== digits) return false
      // Two letters apart, but not a typo: "South Africa" and "North Africa", "Eastern" and "Western".
      const other = key.split(' ')
      if (norm.split(' ').some((w) => isCompass(w) && !other.includes(w))) return false
      const bound = Math.floor(Math.min(typed.length, name.length) / LETTERS_PER_EDIT)
      return bound > 0 && osaDistance(typed, name, bound) <= bound
    }),
  )
}

/**
 * An answer with `fuzzy: 'off'` is suggested for a typo too: the player confirms it, so nothing is scored by mistake.
 * Null when the answer should be scored as typed: it already matches, or it looks like nothing on the list.
 * Answers outside the Top 10 are suggested too, so a suggestion never says that an answer scores.
 */
export function suggestAnswer(input: string, question: Question): Suggestion | null {
  const match = matchAnswer(input, question)
  if (match.kind === 'ranked' || match.kind === 'extra') return null
  if (match.kind === 'ambiguous') return { kind: 'vague' }

  const norm = normalize(input)
  const typed = wordsOf(norm)
  if (typed.length === 0 || /^[\d\s]+$/.test(norm)) return null
  const entries: Entry[] = [...question.answers, ...question.extraAnswers]
  // Words from the question say nothing about which answer is meant: "river" when it asks for rivers.
  const asked = new Set(normalize(question.prompt).split(' '))
  const common = (w: string) => COMMON_WORDS.has(w) || asked.has(w)
  const telling = (w: string) => w.length >= MIN_WORD && !isNumber(w) && !common(w)

  const fits = entries.filter((e) =>
    [titleOf(e.canonical), e.canonical, ...e.aliases].some((raw) => {
      const name = wordsOf(normalize(raw))
      return isPartOf(typed, name) || (name.some(telling) && isWrappedIn(typed, name, common))
    }),
  )
  if (fits.length > 0) {
    const [only] = fits
    const name = only && fits.length === 1 ? wordsOf(normalize(titleOf(only.canonical))) : null
    if (name && leavesOutKeyWord(typed, name)) return { kind: 'vague' }
    if (typed.some(telling)) return oneOf(fits)
    // Common words only: enough of them together still name one answer ("lord rings return king").
    if (name && typed.length > 1 && letters(typed) / letters(name) >= 0.5) return oneOf(fits)
    return letters(typed) >= MIN_WORD ? { kind: 'vague' } : null
  }

  const near = misspelt(norm, entries)
  return near.length > 0 ? oneOf(near) : null
}

import type { ExtraAnswer, Question, RankedAnswer } from '../question'
import { COMMON_WORDS, KIND_WORDS, LINK_WORDS } from './commonWords'
import { matchAnswer } from './matchAnswer'
import { compactKey, normalize } from './normalize'
import { osaDistance } from './osa'
import { titleOf } from './sharedTitle'

/**
 * What the game says about an answer that nearly fits, before it is scored (ADR-0033). Nothing is locked in:
 * - `near`: it looks like one answer; `text` goes in the box for the player to confirm;
 * - `vague`: it could be more than one thing, so the player is asked for another word;
 * - `revealed`: it is the answer the question has already shown, so the player is asked for another (ADR-0055).
 */
export type Suggestion =
  { kind: 'near'; text: string } | { kind: 'vague' } | { kind: 'revealed'; text: string }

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
/** A single shorter word, against a single-word answer, may have one slip from this length: "Kyiev". At four, "Iron" is Iran. */
const MIN_SHORT_MISSPELT = 5
/** Two slips are allowed in a shorter answer when the longer spelling has this many letters: "Idinesia". */
const MIN_TWO_SLIPS = 9

const isNumber = (word: string) =>
  /\d/.test(word) || /^([ivx]+|two|three|four|five|six|seven|eight|nine|ten)$/.test(word)
const isCompass = (word: string) => /^(north|south|east|west)(ern)?$/.test(word)
const letters = (words: readonly string[]) => words.reduce((n, w) => n + w.length, 0)
const wordsOf = (norm: string) => norm.split(' ').filter((w) => w && !LINK_WORDS.has(w))

const NUMBERS: Readonly<Record<string, string>> = Object.fromEntries(
  [
    ['one', 'i'],
    ['two', 'ii'],
    ['three', 'iii'],
    ['four', 'iv'],
    ['five', 'v'],
    ['six', 'vi'],
    ['seven', 'vii'],
    ['eight', 'viii'],
    ['nine', 'ix'],
    ['ten', 'x'],
  ].flatMap((names, i) => names.map((name) => [name, String(i + 1)])),
)
/** "two" and "II" are 2. */
const digitsOf = (word: string) => NUMBERS[word] ?? word

/**
 * A word without its ending: "spit", "spits" and "spitting" are the same word, and so are "snore" and "snoring".
 * Null when too little is left to tell. Only for comparing two words, so it needn't be a real word.
 */
function rootOf(word: string): string | null {
  const root = word
    .replace(/(ing|ed|s)$/, '')
    .replace(/e$/, '')
    .replace(/([^aeiou])\1$/, '$1')
  return root.length >= 2 && /[aeiouy]/.test(root) ? root : null
}

/** One of the two ends in "-ing" and is otherwise the same word. "Luca" and "Lucas" are two names, not two endings. */
function sameButEnding(typed: string, word: string): boolean {
  if (!/ing$/.test(typed) && !/ing$/.test(word)) return false
  const root = rootOf(typed)
  return typed.length >= 3 && word.length >= 3 && root !== null && root === rootOf(word)
}

function sameWord(typed: string, word: string, typos = true): boolean {
  if (typed === word || digitsOf(typed) === digitsOf(word) || sameButEnding(typed, word))
    return true
  if (!typos || isNumber(typed) || isNumber(word) || typed[0] !== word[0]) return false
  const shorter = Math.min(typed.length, word.length)
  const bound = shorter < 5 ? 0 : shorter < 9 ? 1 : 2
  return bound > 0 && osaDistance(typed, word, bound) <= bound
}

function slipInShort(typed: string, word: string): boolean {
  const short = Math.min(typed.length, word.length)
  return (
    (short === 3 || short === 4) &&
    Math.max(typed.length, word.length) >= 4 &&
    !isNumber(typed) &&
    !isNumber(word) &&
    typed[0] === word[0] &&
    osaDistance(typed, word, 1) <= 1
  )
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
  // A slip in a four-letter word is forgiven only beside a longer word that is spelt right: "Bete Davis".
  const anchored = typed.some(
    (t) => t.length >= MIN_WORD && !COMMON_WORDS.has(t) && name.includes(t),
  )
  return typed.every((t, i) => {
    const unfinished = i === typed.length - 1 && t.length >= MIN_PREFIX && name.length > 1
    return pool.some(
      (w) =>
        sameWord(t, w, !lone) || (unfinished && w.startsWith(t)) || (anchored && slipInShort(t, w)),
    )
  })
}

/** The same words in the same order, whatever their endings: "make the bed", "cook", "toy story two". */
const isReworded = (typed: readonly string[], name: readonly string[]) =>
  typed.length === name.length &&
  typed.every((t, i) => {
    const w = name[i] ?? ''
    return t === w || digitsOf(t) === digitsOf(w) || sameButEnding(t, w)
  })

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

/** "Mission Impossible two" is not a misspelling of the first film. */
const numbersIn = (norm: string) =>
  norm
    .split(' ')
    .filter((w) => isNumber(w))
    .map(digitsOf)
    .join(' ')

/**
 * The same answer without what a player adds to be clear: "Toy Story 2 film", "Thriller by Michael Jackson". Also
 * without a "the" run into the next word, which `normalize` can't see.
 */
function* plainer(norm: string): Generator<string> {
  const words = norm.split(' ')
  // The last word first: "The Jungle Book film" is The Jungle Book, not Jungle.
  if (words.length > 1 && KIND_WORDS.has(words.at(-1) ?? '')) yield words.slice(0, -1).join(' ')
  const kept = words.filter((w) => !KIND_WORDS.has(w))
  while (kept.length > 1 && LINK_WORDS.has(kept[0] ?? '')) kept.shift()
  if (kept.length > 0 && kept.length < words.length) yield kept.join(' ')
  const by = words.lastIndexOf('by')
  if (by > 0 && by < words.length - 1) yield words.slice(0, by).join(' ')
  if (words.length === 1 && /^the.{5}/.test(norm)) yield norm.slice(3)
}

/** `typed` and `name` (no spaces) are close enough to ask "Did you mean?". */
function isSlipOf(typed: string, name: string): boolean {
  const shorter = Math.min(typed.length, name.length)
  // A wrong first letter is a slip only in a long answer with nothing else wrong: "vlack panther".
  if (typed[0] !== name[0]) return shorter >= MIN_MISSPELT && osaDistance(typed, name, 1) <= 1
  const two = shorter >= MIN_MISSPELT && Math.max(typed.length, name.length) >= MIN_TWO_SLIPS
  const bound = Math.max(Math.floor(shorter / LETTERS_PER_EDIT), two ? 2 : 0)
  return bound > 0 && osaDistance(typed, name, bound) <= bound
}

/** Answers this could be a misspelling of, more loosely than scoring allows. */
function misspelt(norm: string, entries: readonly Entry[]): Entry[] {
  const short = norm.length < MIN_MISSPELT
  if (short && (norm.length < MIN_SHORT_MISSPELT || norm.includes(' '))) return []
  const typed = compactKey(norm)
  const numbers = numbersIn(norm)
  return entries.filter((e) =>
    [e.canonical, ...e.aliases].some((raw) => {
      const key = normalize(raw)
      if (numbersIn(key) !== numbers || (short && key.includes(' '))) return false
      // Two letters apart, but not a typo: "South Africa" and "North Africa", "Eastern" and "Western".
      const other = key.split(' ')
      if (norm.split(' ').some((w) => isCompass(w) && !other.includes(w))) return false
      const name = compactKey(key)
      return short
        ? typed[0] === name[0] && osaDistance(typed, name, 1) <= 1
        : isSlipOf(typed, name)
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
  for (const text of plainer(norm)) {
    const m = matchAnswer(text, question)
    if (m.kind === 'ambiguous') return { kind: 'vague' }
    if (m.kind === 'ranked' || m.kind === 'extra')
      return {
        kind: 'near',
        text: m.via === 'shared' ? titleOf(m.entry.canonical) : m.entry.canonical,
      }
  }

  const entries: Entry[] = [...question.answers, ...question.extraAnswers]
  const namesOf = (e: Entry) =>
    [titleOf(e.canonical), e.canonical, ...e.aliases].map((raw) => wordsOf(normalize(raw)))
  const reworded = entries.filter((e) => namesOf(e).some((name) => isReworded(typed, name)))
  if (reworded.length > 0) return oneOf(reworded)

  // Words from the question say nothing about which answer is meant: "river" when it asks for rivers.
  const asked = new Set(normalize(question.prompt).split(' '))
  const common = (w: string) => COMMON_WORDS.has(w) || asked.has(w)
  const telling = (w: string) => w.length >= MIN_WORD && !isNumber(w) && !common(w)

  const fits = entries.filter((e) =>
    namesOf(e).some(
      (name) => isPartOf(typed, name) || (name.some(telling) && isWrappedIn(typed, name, common)),
    ),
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

import { describe, expect, it } from 'vitest'
import { seedQuestions } from '../data/seedQuestions'
import { matchAnswer, normalize, type MatchResult, type Question } from '@t10/domain'

const q = (id: string): Question => {
  const found = seedQuestions.find((x) => x.id === id)
  if (!found) throw new Error(id)
  return found
}

const STATES = 'geo-us-states-by-total-area'
const BODIES = 'sci-largest-solar-system-bodies-by-diameter'
const PRESIDENTS = 'hist-longest-lived-us-presidents'
const FILMS = 'film-highest-grossing-films-worldwide'
const MOONS = 'sci-largest-moons-by-diameter'

const outcome = (r: MatchResult) =>
  r.kind === 'ranked' || r.kind === 'extra' ? `${r.kind}:${r.rank}` : r.kind

describe('normalize', () => {
  it.each([
    ['  Café  ', 'cafe'],
    ['Hydrógen', 'hydrogen'],
    ['The Incredibles', 'incredibles'],
    ['the', 'the'],
    ['Wall-E', 'wall e'],
    ['Monsters, Inc.', 'monsters inc'],
    ['Mt Everest', 'mount everest'],
    ['A Bug’s Life', 'bugs life'],
    ['Rock & Roll', 'rock and roll'],
    ['ＡＬＡＳＫＡ', 'alaska'],
  ])('%j -> %j', (input, expected) => {
    expect(normalize(input)).toBe(expected)
  })
})

describe('matching: accepts', () => {
  const table: [string, string, string][] = [
    // case, whitespace, punctuation
    [STATES, 'ALASKA', 'ranked:1'],
    [STATES, '  new   mexico ', 'ranked:5'],
    [STATES, 'New-Mexico', 'ranked:5'],
    [STATES, 'alaska!', 'ranked:1'],
    // accents
    [BODIES, 'Júpiter', 'ranked:2'],
    [BODIES, 'SÁTURN', 'ranked:3'],
    // aliases
    [STATES, 'tx', 'ranked:2'],
    [STATES, 'Cali', 'ranked:3'],
    [PRESIDENTS, 'Carter', 'ranked:1'],
    [PRESIDENTS, 'jq adams', 'extra:11'],
    [PRESIDENTS, 'Van Buren', 'extra:12'],
    [FILMS, 'endgame', 'ranked:2'],
    [FILMS, 'Spiderman No Way Home', 'ranked:7'],
    [FILMS, 'Spider Man No Way Home', 'ranked:7'],
    [FILMS, 'Avatar 2', 'ranked:3'],
    [FILMS, 'Force Awakens', 'ranked:5'],
    [MOONS, 'The Moon', 'ranked:5'],
    [MOONS, 'luna', 'ranked:5'],
    // one-edit typos (5-8 chars) and two-edit typos (9+ chars)
    [STATES, 'Calfornia', 'ranked:3'],
    [STATES, 'Arizonna', 'ranked:6'],
    [STATES, 'Nevda', 'ranked:7'],
    [BODIES, 'Jupitre', 'ranked:2'],
    [BODIES, 'Neptne', 'ranked:5'],
    [PRESIDENTS, 'Thomas Jeferson', 'ranked:9'],
    [PRESIDENTS, 'Ronald Regan', 'ranked:4'],
    // just outside the Top 10
    [STATES, 'Michigan', 'extra:11'],
    [FILMS, 'The Avengers', 'extra:11'],
    [FILMS, 'Furious 7', 'extra:12'],
  ]
  it.each(table)('%s: %j -> %s', (id, input, expected) => {
    expect(outcome(matchAnswer(input, q(id)))).toBe(expected)
  })

  it('reports how the match was made', () => {
    const via = (input: string, id = STATES) => {
      const r = matchAnswer(input, q(id))
      return r.kind === 'ranked' || r.kind === 'extra' ? r.via : r.kind
    }
    expect(via('Texas')).toBe('exact')
    expect(via('TX')).toBe('alias')
    expect(via('Texsas')).toBe('fuzzy')
  })
})

describe('matching: Roman numeral suffixes', () => {
  const base = q(STATES)
  const withPeaks = (names: string[]): Question => ({
    ...base,
    answers: base.answers.map((a, i) => ({
      ...a,
      canonical: names[i] ?? a.canonical,
      aliases: names[i] ? [] : a.aliases,
    })),
  })

  it('does not fuzzy-match a different numeral', () => {
    const only = withPeaks(['Annapurna I'])
    expect(outcome(matchAnswer('Annapurna II', only))).toBe('none')
    expect(outcome(matchAnswer('Annapurna I', only))).toBe('ranked:1')
  })

  it('still tolerates typos and keeps numerals distinct', () => {
    const both = withPeaks(['Annapurna I', 'Annapurna II'])
    expect(outcome(matchAnswer('Annapurna II', both))).toBe('ranked:2')
    expect(outcome(matchAnswer('Anapurna II', both))).toBe('ranked:2')
  })
})

describe('matching: false-positive table', () => {
  const rejects: [string, string, string][] = [
    // blank / nothing
    [STATES, '', 'none'],
    [STATES, '   ', 'none'],
    [STATES, '...', 'none'],
    // near-misses that are different words
    [STATES, 'Arkansas', 'none'],
    [STATES, 'Oregano', 'none'],
    [STATES, 'Dakota', 'none'],
    [STATES, 'Virginia', 'none'],
    [STATES, 'New York', 'none'],
    [STATES, 'united', 'none'],
    [STATES, 'united states', 'none'],
    // too short for fuzzy, or digits
    [STATES, 'Tex', 'none'],
    [STATES, 'Nev', 'none'],
    [STATES, 'ZZ', 'none'],
    [BODIES, 'Jx', 'none'],
    [BODIES, '1', 'none'],
    [BODIES, '42', 'none'],
    // first-character change is never fuzzy
    [BODIES, 'Zupiter', 'none'],
    [BODIES, 'Xaturn', 'none'],
    [BODIES, 'Aranus', 'none'],
    // short answers allow no edits
    [BODIES, 'Mers', 'none'],
    [BODIES, 'Suns', 'none'],
    [MOONS, 'Moan', 'none'],
    // surnames and first names are not accepted unless they are aliases
    [PRESIDENTS, 'Adams', 'none'],
    [PRESIDENTS, 'John', 'none'],
    [PRESIDENTS, 'James', 'none'],
    [PRESIDENTS, 'Quincy', 'none'],
    [PRESIDENTS, 'George', 'none'],
    [PRESIDENTS, 'Roosevelt', 'none'],
    [PRESIDENTS, 'Lincoln', 'none'],
    // substrings and supersets
    [FILMS, 'Avatar 3', 'none'],
    [FILMS, 'Star Wars', 'none'],
    [FILMS, 'Jurassic', 'none'],
    [FILMS, 'Spider-Man', 'none'],
    [FILMS, 'Inside Out 3', 'none'],
    [FILMS, 'Frozen', 'none'],
    // wrong subject entirely
    [BODIES, 'Pluto', 'none'],
    [MOONS, 'Mars', 'none'],
    [FILMS, 'Shrek', 'none'],
  ]
  it.each(rejects)('%s: %j -> %s', (id, input, expected) => {
    expect(outcome(matchAnswer(input, q(id)))).toBe(expected)
  })

  it('an extra answer is never promoted into a ranked one by a typo', () => {
    const r = matchAnswer('Mercury', q(BODIES))
    expect(r.kind).toBe('extra')
    const typo = matchAnswer('Mercruy', q(BODIES))
    expect(typo.kind === 'ranked').toBe(false)
  })

  it('matching is deterministic', () => {
    const a = matchAnswer('Calfornia', q(STATES))
    const b = matchAnswer('Calfornia', q(STATES))
    expect(a).toEqual(b)
  })

  it('never throws on hostile input', () => {
    const nasty = [
      '\u0000',
      '𝒜𝓁𝒶𝓈𝓀𝒶',
      '<script>alert(1)</script>',
      'a'.repeat(5000),
      '\n\t',
      '%s%s%s',
    ]
    for (const input of nasty) {
      expect(() => matchAnswer(input, q(STATES))).not.toThrow()
    }
  })
})

import { describe, expect, it } from 'vitest'
import {
  REST_MAX_MS,
  SUGGESTIONS_PER_QUESTION,
  createRound,
  droppedAtDeadline,
  matchAnswer,
  roundReducer,
  suggestAnswer,
  suggestionFor,
  type Question,
} from '@t10/domain'
import { seedQuestions } from '../data/seedQuestions'

// ADR-0033: an answer that nearly fits is suggested, for the player to confirm.

const template = seedQuestions[0] as Question

/** A question with these answers: #1 to #10, then outside the Top 10. */
const asking = (
  prompt: string,
  names: string[],
  over: Partial<Question['answers'][number]> = {},
) => {
  const entry = (canonical: string, i: number) => ({ rank: i + 1, canonical, aliases: [], ...over })
  const all = names.map(entry)
  return {
    ...template,
    prompt,
    answers: all.slice(0, 10),
    extraAnswers: all.slice(10),
  } as Question
}
const films = asking('Name one of the 10 biggest films.', [
  'Pirates of the Caribbean: Dead Man’s Chest',
  'Harry Potter and the Deathly Hallows: Part 2',
  'The Lord of the Rings: The Return of the King',
  'Frozen II',
  'The Lion King (2019)',
  'The Lion King (1994)',
  'Spider-Man: No Way Home',
  'Super Mario Bros.',
  'Star Wars: The Force Awakens',
  'Star Wars: The Last Jedi',
  'The Shawshank Redemption',
])
const countries = asking('Name one of the 10 largest countries.', [
  'Democratic Republic of the Congo',
  'South Sudan',
  'United States',
  'United Arab Emirates',
  'Nigeria',
  'Mexico',
  'Indonesia',
  'South Africa',
  'Kyrgyzstan',
  'Peru',
])

const chores = asking('Name one of the 10 household chores people like most.', [
  'Cooking',
  'Making the bed',
  'Washing up',
  'Ironing',
  'Tidying up',
  'Dropping litter',
  'Spitting',
  'Snoring',
  'Flying',
  'Lucas',
])
const sequels = asking('Name one of the 10 biggest films.', [
  'Toy Story',
  'Toy Story 2',
  'Grand Theft Auto V',
  'The Jungle Book',
  'Bette Davis Eyes',
  'Heights',
  'Thriller',
  'Mission: Impossible',
  'The Lion King (1994)',
  'Fear Street',
])

const places = asking('Name one of the 10 biggest places.', [
  'Indonesia',
  'Kyiv',
  'Black Panther',
  'Iran',
  'Slovenia',
])

const near = (text: string) => ({ kind: 'near', text })
const vague = { kind: 'vague' }

describe('suggestAnswer', () => {
  it.each([
    ['one telling word of a long name', 'caribbean', films, near(films.answers[0]!.canonical)],
    ['small words left out', 'pirates caribbean', films, near(films.answers[0]!.canonical)],
    ['words in another order', 'way home spiderman', films, near('Spider-Man: No Way Home')],
    ['a misspelt word', 'shawshenk', films, near('The Shawshank Redemption')],
    [
      'an unfinished last word',
      'democratic repub',
      countries,
      near(countries.answers[0]!.canonical),
    ],
    [
      'common words, but most of the name',
      'lord rings return king',
      films,
      near(films.answers[2]!.canonical),
    ],
    ['everyday words around the name', 'republic of indonesia', countries, null],
    ['an answer outside the Top 10 too', 'redemption', films, near('The Shawshank Redemption')],
    [
      'a long name with several typos',
      'demacratic republik of tha congo',
      countries,
      near(countries.answers[0]!.canonical),
    ],
    ['a title two answers share', 'lion king the', films, near('The Lion King')],
  ])('%s', (_, typed, question, expected) => {
    expect(suggestAnswer(typed, question)).toEqual(expected)
  })

  it.each([
    ['spit', 'Spitting'],
    ['spits', 'Spitting'],
    ['cook', 'Cooking'],
    ['iron', 'Ironing'],
    ['fly', 'Flying'],
    ['snore', 'Snoring'],
    ['make the bed', 'Making the bed'],
    ['wash up', 'Washing up'],
    ['drop litter', 'Dropping litter'],
  ])('another ending of the same word: %s', (typed, text) => {
    expect(suggestAnswer(typed, chores)).toEqual(near(text))
  })

  it.each([
    ['toy story two', 'Toy Story 2'],
    ['toy story ii', 'Toy Story 2'],
    ['grand theft auto five', 'Grand Theft Auto V'],
    ['toy story 2 film', 'Toy Story 2'],
    ['the jungle book film', 'The Jungle Book'],
    ['fear of heights', 'Heights'],
    ['thriller by michael jackson', 'Thriller'],
    ['thejunglebook', 'The Jungle Book'],
    ['bete eyes', 'Bette Davis Eyes'],
    ['bete davis', 'Bette Davis Eyes'],
  ])('numbers, extra words and slips in short words: %s', (typed, text) => {
    expect(suggestAnswer(typed, sequels)).toEqual(near(text))
  })

  it.each([
    ['idinesia', 'Indonesia'],
    ['vlack panther', 'Black Panther'],
    ['kyvi', null],
    ['slovakia', null],
    ['iron', null],
  ])('a worse slip, without taking another name for it: %s', (typed, text) => {
    expect(suggestAnswer(typed, places)).toEqual(text === null ? null : near(text))
  })

  it('takes one slip in a five-letter word', () => {
    expect(suggestAnswer('lyvov', asking('Name a city.', ['Lvov']))).toEqual(near('Lvov'))
  })

  it.each([
    ['a sequel that is not on the list', 'mission impossible two', sequels],
    ['another name, not another ending', 'luca', chores],
    ['another word that starts the same', 'spot', chores],
  ])('is not fooled by %s', (_, typed, question) => {
    expect(suggestAnswer(typed, question)).toBeNull()
  })

  it.each([
    ['fits two answers', 'star wars', films],
    ['only a common word', 'united', countries],
    ['a first name', 'harry', films],
    ['another film has that name: the number is missing', 'frozen', films],
    ['another country has that name: the compass point is missing', 'sudan', countries],
  ])('asks for another word: %s', (_, typed, question) => {
    expect(suggestAnswer(typed, question)).toEqual(vague)
  })

  it.each([
    ['it already matches', 'peru', countries],
    ['a small typo that scores by itself', 'Kyrgyzstn', countries],
    ['a shorter name that is another country', 'niger', countries],
    ['a longer name that is another place', 'new mexico', countries],
    ['a compass opposite', 'north africa', countries],
    ['nothing like it', 'atlantis', countries],
    ['only a number', '2', films],
    ['only small words', 'of the', films],
    ['nothing typed', '  ', films],
  ])('scores it as typed: %s', (_, typed, question) => {
    expect(suggestAnswer(typed, question)).toBeNull()
  })

  it('every suggestion in the bank scores once confirmed', () => {
    const failed: string[] = []
    seedQuestions.forEach((q, i) => {
      // One answer per question is enough to cover the bank.
      const entries = [...q.answers, ...q.extraAnswers]
      const { canonical } = entries[i % entries.length]!
      const s = suggestAnswer(canonical.split(' ').reverse().join(' '), q)
      if (s?.kind !== 'near') return
      const { kind } = matchAnswer(s.text, q)
      if (kind !== 'ranked' && kind !== 'extra') failed.push(`${q.id}: ${s.text}`)
    })
    expect(failed).toEqual([])
  })
})

describe('suggestionFor', () => {
  const T0 = 1_800_000_000_000
  const playing = roundReducer(
    createRound({
      roundId: 'unl-easy',
      mode: 'unlimited',
      difficulty: 'easy',
      timing: 'timed',
      questions: Array.from({ length: 6 }, (_, i) => ({ ...films, id: `q-${i}` })),
    }),
    { type: 'START', now: T0 },
  )
  const END = playing.endsAt as number

  it('is offered a limited number of times a question', () => {
    expect(suggestionFor(playing, 'caribbean', T0, SUGGESTIONS_PER_QUESTION - 1)).not.toBeNull()
    expect(suggestionFor(playing, 'caribbean', T0, SUGGESTIONS_PER_QUESTION)).toBeNull()
  })

  it('stops at the deadline, when there is no time left to confirm', () => {
    expect(suggestionFor(playing, 'caribbean', END - 1, 0)).not.toBeNull()
    expect(suggestionFor(playing, 'caribbean', END, 0)).toBeNull()
  })

  it('counts a rest that is still running, as the clock does', () => {
    const resting = { ...playing, pausedAt: END - 1000 }
    expect(suggestionFor(resting, 'caribbean', END + 5000, 0)).not.toBeNull()
    expect(suggestionFor(resting, 'caribbean', END + REST_MAX_MS, 0)).toBeNull()
  })

  it('on Hard, a nearly right answer that arrives too late to confirm is dropped, a wrong one is not', () => {
    const hard = { ...playing, config: { ...playing.config, difficulty: 'hard' as const } }
    expect(droppedAtDeadline(hard, 'caribbean')).toBe(true)
    expect(droppedAtDeadline(hard, 'Titanic')).toBe(false)
    expect(droppedAtDeadline(hard, 'Frozen II')).toBe(false)
    expect(droppedAtDeadline(playing, 'caribbean')).toBe(false)
  })

  it('is offered again on a second guess', () => {
    const held = roundReducer(playing, { type: 'SUBMIT', text: 'nonsense', now: T0 })
    const again = roundReducer(held, { type: 'RETRY', now: T0 + 1000 })
    expect(suggestionFor(again, 'caribbean', T0 + 2000, 1)).not.toBeNull()
  })

  it('is not offered while a miss waits for its second guess', () => {
    const held = roundReducer(playing, { type: 'SUBMIT', text: 'nonsense', now: T0 })
    expect(suggestionFor(held, 'caribbean', T0, 0)).toBeNull()
  })
})

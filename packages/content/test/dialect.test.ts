import { matchAnswer, type Question } from '@t10/domain'
import { describe, expect, it } from 'vitest'
import { seedQuestions } from '../src/seedQuestions'
import { EXCEPTIONS, OTHER_NAMES, SPELLINGS } from './dialect'

const inPlay = seedQuestions.filter((q) => q.verification.approvalStatus !== 'retired')

const swapWord = (name: string, from: string, to: string) =>
  name.replace(new RegExp(`(?<![\\p{L}'])${from}(?![\\p{L}'])`, 'giu'), (found) =>
    /^\p{Lu}/u.test(found) ? to.charAt(0).toUpperCase() + to.slice(1) : to,
  )

/** `name` with each word that is spelled differently across the Atlantic swapped, one name per swap. */
const respelled = (name: string) =>
  SPELLINGS.flatMap(([british, american]) => [
    swapWord(name, british, american),
    swapWord(name, american, british),
  ]).filter((swapped) => swapped !== name)

/** British or American names that don't count as the answer they belong to. */
function unmatched(q: Question): string[] {
  return [...q.answers, ...q.extraAnswers].flatMap((a) => {
    const names = [
      ...(OTHER_NAMES[a.canonical] ?? []),
      ...[a.canonical, ...a.aliases].flatMap(respelled),
    ]
    return [...new Set(names)]
      .filter((name) => !EXCEPTIONS[q.id]?.includes(name))
      .filter((name) => {
        const r = matchAnswer(name, q)
        return !((r.kind === 'ranked' || r.kind === 'extra') && r.rank === a.rank)
      })
      .map((name) => `${a.canonical}: ${name}`)
  })
}

describe('British and American names', () => {
  it('all count in every question in play', () => {
    expect(inPlay.flatMap((q) => unmatched(q).map((u) => `${q.id}: ${u}`))).toEqual([])
  })

  it.each([
    ['sport-most-licensed-sports-france', 'soccer', 'Football'],
    ['sport-most-played-sports-usa-2023', 'football', 'Soccer'],
    ['sport-activities-most-injuries-us-2024', 'football', 'American football'],
    ['food-full-english-breakfast-items-2017', 'fries', 'Chips'],
    ['art-most-liked-household-chores-2025', 'taking out the trash', 'Taking the bins out'],
  ])('%s: "%s" counts as %s', (id, typed, canonical) => {
    const q = inPlay.find((x) => x.id === id)
    expect(q && matchAnswer(typed, q)).toMatchObject({ entry: { canonical } })
  })
})

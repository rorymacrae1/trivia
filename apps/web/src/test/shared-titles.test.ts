import { describe, expect, it } from 'vitest'
import { matchAnswer, type MatchResult, type Question } from '@t10/domain'
import { seedQuestions } from '../data/seedQuestions'

// ADR-0025: a typed title that fits more than one answer counts as the lowest-scoring one.

const q = (id: string): Question => {
  const found = seedQuestions.find((x) => x.id === id)
  if (!found) throw new Error(id)
  return found
}
const MUSICALS = 'film-highest-grossing-musical-films-worldwide'
const GAME_SHOWS = 'tv-game-shows-most-episodes-worldwide'
const CHILDRENS = 'tv-childrens-programmes-most-episodes-worldwide'
const RIVERS = 'nature-longest-rivers-united-states'
const PAINTINGS = 'art-most-expensive-auction-paintings'

const outcome = (r: MatchResult) =>
  r.kind === 'ranked' || r.kind === 'extra' ? `${r.kind}:${r.rank}:${r.via}` : r.kind

/** The states question with its answers renamed by rank, aliases dropped. */
function renamed(names: Record<number, string>, fuzzy?: 'off'): Question {
  const states = q('geo-us-states-by-total-area')
  const rename = <T extends Question['answers'][number]>(a: T): T => {
    const canonical = names[a.rank]
    return canonical === undefined ? a : { ...a, canonical, aliases: [], ...(fuzzy && { fuzzy }) }
  }
  return {
    ...states,
    answers: states.answers.map(rename),
    extraAnswers: states.extraAnswers.map(rename),
  }
}

describe('shared titles in the bank', () => {
  it.each([
    // 2019 is #1 (1 point), 1994 is #8 (8 points).
    [MUSICALS, 'the lion king', 'ranked:1:shared'],
    [MUSICALS, 'Lion King', 'ranked:1:shared'],
    [MUSICALS, 'lionking', 'ranked:1:shared'],
    [MUSICALS, 'the lion kng', 'ranked:1:shared'],
    // Naming the version still picks it.
    [MUSICALS, 'the lion king 1994', 'ranked:8:exact'],
    [MUSICALS, 'the lion king (2019)', 'ranked:1:exact'],
    [MUSICALS, 'original lion king', 'ranked:8:alias'],
    [MUSICALS, 'the lion king 2003', 'none'],
    // The Australian one is outside the Top 10: the title is accepted, so the one that scores counts.
    [CHILDRENS, 'play school', 'ranked:2:shared'],
    // One entry has exactly this name, so it is that entry.
    [GAME_SHOWS, 'wheel of fortune', 'ranked:6:exact'],
    [RIVERS, 'colorado river', 'ranked:5:exact'],
    [PAINTINGS, 'nu couche', 'ranked:7:exact'],
  ])('%s: %j -> %s', (id, input, expected) => {
    expect(outcome(matchAnswer(input, q(id)))).toBe(expected)
  })
})

describe('shared titles: rules', () => {
  it('counts the lowest-scoring of three', () => {
    const three = renamed({
      9: 'A Star Is Born (1954)',
      4: 'A Star Is Born (1976)',
      6: 'A Star Is Born (2018)',
    })
    expect(outcome(matchAnswer('a star is born', three))).toBe('ranked:4:shared')
  })

  it('counts the closest one when every match is outside the Top 10', () => {
    const outside = renamed({ 12: 'Cinderella (1950)', 11: 'Cinderella (2015)' })
    expect(outcome(matchAnswer('cinderella', outside))).toBe('extra:11:shared')
  })

  it('does not accept a bare title that only one answer has', () => {
    expect(matchAnswer('cinderella', renamed({ 3: 'Cinderella (1950)' })).kind).toBe('none')
  })

  it('does not guess at typos when the entries are exact-only', () => {
    const off = renamed({ 3: 'Cinderella (1950)', 5: 'Cinderella (2015)' }, 'off')
    expect(outcome(matchAnswer('cinderella', off))).toBe('ranked:3:shared')
    expect(matchAnswer('cinderela', off).kind).toBe('none')
  })

  it('does not take a typo that is as close to another answer', () => {
    const near = renamed({ 3: 'Carolina (1950)', 5: 'Carolina (2015)', 7: 'Carolins' })
    expect(outcome(matchAnswer('carolina', near))).toBe('ranked:3:shared')
    expect(matchAnswer('carolinx', near).kind).not.toBe('ranked')
  })

  it('ignores a title that is only symbols', () => {
    const symbols = renamed({ 3: '÷ (Divide)', 5: '+ (Plus)' })
    expect(matchAnswer('÷', symbols).kind).toBe('none')
    expect(outcome(matchAnswer('plus', symbols))).toBe('ranked:5:exact')
  })
})

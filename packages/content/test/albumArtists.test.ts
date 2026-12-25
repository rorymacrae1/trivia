import { matchAnswer, type Question } from '@t10/domain'
import { describe, expect, it } from 'vitest'
import { seedQuestions } from '../src/seedQuestions'
import { ALBUM_ARTISTS, NAMED_AFTER_ARTIST, NO_SINGLE_ARTIST } from './albumArtists'

const albumQuestions = seedQuestions.filter(
  (q) =>
    q.verification.approvalStatus !== 'retired' &&
    q.categoryId === 'music' &&
    /\balbums\b/i.test(q.prompt),
)

/** Best placed first: position N scores N, so the first one scores the fewest points. */
const entriesOf = (q: Question) =>
  [...q.answers, ...q.extraAnswers].toSorted((a, b) => a.rank - b.rank)

describe('artists on album questions', () => {
  it('covers the album questions in play', () => {
    expect(albumQuestions.length).toBeGreaterThanOrEqual(14)
  })

  it.each(albumQuestions.map((q) => [q.id, q] as const))(
    '%s: every album has an artist',
    (_, q) => {
      const known = new Set([...ALBUM_ARTISTS.flatMap((a) => a.albums), ...NO_SINGLE_ARTIST])
      expect(entriesOf(q).flatMap((e) => (known.has(e.canonical) ? [] : [e.canonical]))).toEqual([])
    },
  )

  it.each(albumQuestions.map((q) => [q.id, q] as const))(
    '%s: the artist counts as their best-placed album',
    (_, q) => {
      const wrong = ALBUM_ARTISTS.flatMap(({ names, albums }) => {
        const theirs = entriesOf(q).filter((e) => albums.includes(e.canonical))
        const expected = theirs.find((e) => e.canonical === NAMED_AFTER_ARTIST[q.id]) ?? theirs[0]
        if (!expected) return []
        return names.flatMap((name) => {
          const r = matchAnswer(name, q)
          const ok = (r.kind === 'ranked' || r.kind === 'extra') && r.rank === expected.rank
          return ok ? [] : [`${name} should count as ${expected.canonical}`]
        })
      })
      expect(wrong).toEqual([])
    },
  )

  it.each(albumQuestions.map((q) => [q.id, q] as const))('%s: says the artist counts', (_, q) => {
    expect(q.explainer).toMatch(/You can name the album or the artist\.$/)
  })
})

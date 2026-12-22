import { describe, expect, it } from 'vitest'
import { loadCommittedContent } from '../scripts/loadContent'
import { promoteDrafts } from '../scripts/promoteDrafts'

describe('promoteDrafts: the schedule follows the questions it promotes', () => {
  const content = loadCommittedContent()
  const firstDate = Object.keys(content.schedule.entries).sort()[0] as string
  const pinned = content.schedule.entries[firstDate]?.easy[0] as {
    id: string
    contentVersion: number
  }

  it('re-pins a day to the current version of a question that has moved on', () => {
    // As after a content revision: the seed holds version N+1, the append-only schedule still pins N.
    const moved = {
      ...content,
      questions: content.questions.map((q) =>
        q.id === pinned.id ? { ...q, contentVersion: pinned.contentVersion + 1 } : q,
      ),
    }
    const promoted = promoteDrafts(moved, '2026-12-08', 'test')
    expect(promoted.schedule.entries[firstDate]?.easy[0]).toEqual({
      id: pinned.id,
      contentVersion: pinned.contentVersion + 1,
    })
    // The committed schedule itself is not edited.
    expect(content.schedule.entries[firstDate]?.easy[0]?.contentVersion).toBe(pinned.contentVersion)
  })

  it('leaves a pin to a question that is not in the bank as it is, for the importer to refuse', () => {
    const gone = { ...content, questions: content.questions.filter((q) => q.id !== pinned.id) }
    expect(promoteDrafts(gone, '2026-12-08', 'test').schedule.entries[firstDate]?.easy[0]).toEqual(
      pinned,
    )
  })

  it('still makes every day non-prototype and every question verified', () => {
    const promoted = promoteDrafts(content, '2026-12-08', 'test')
    expect(Object.values(promoted.schedule.entries).every((e) => e.prototype === false)).toBe(true)
    expect(promoted.questions.every((q) => q.verification.approvalStatus === 'verified')).toBe(true)
  })
})

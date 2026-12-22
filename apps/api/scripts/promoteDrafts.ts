/**
 * NOT FOR PRODUCTION. Every committed seed question is still a draft and every schedule day a prototype, which the
 * importer never publishes (ADR-0011, ADR-0014 §8). The e2e and staging databases promote them to verified so
 * Daily and Unlimited have content. Only `e2e-server.ts`, `staging-server.ts` and `content-import.ts --promote-drafts` (staging deploys, guarded) may call this.
 */
import type { loadCommittedContent } from './loadContent'

type Content = ReturnType<typeof loadCommittedContent>

/**
 * The committed schedule is append-only, so a past day keeps pinning the version its questions had then, while the
 * seed holds only the current version of each question. A fresh database (e2e, CI, `npm run staging --reset`) has
 * never seen the older versions, so every pin follows its question's current version here. Test and staging data
 * only: a real database already holds the versions its published days pin, and never goes through this.
 */
export function currentPins(content: Content) {
  const current = new Map(content.questions.map((q) => [q.id, q.contentVersion]))
  const follow = (refs: { id: string; contentVersion: number }[]) =>
    refs.map((r) => ({ ...r, contentVersion: current.get(r.id) ?? r.contentVersion }))
  return Object.fromEntries(
    Object.entries(content.schedule.entries).map(([date, entry]) => [
      date,
      {
        ...entry,
        prototype: false,
        easy: follow(entry.easy),
        medium: follow(entry.medium),
        hard: follow(entry.hard),
      },
    ]),
  )
}

/** Drafts become verified. A retired question stays retired, unless a day from `today` on still pins it. */
export function promoteDrafts(content: Content, on: string, by: string, today: string) {
  const pinned = new Set(
    Object.entries(content.schedule.entries)
      .filter(([date]) => date >= today)
      .flatMap(([, e]) => [...e.easy, ...e.medium, ...e.hard].map((r) => r.id)),
  )
  const statusOf = (q: Content['questions'][number]) =>
    q.verification.approvalStatus === 'retired' && !pinned.has(q.id)
      ? ('retired' as const)
      : ('verified' as const)
  return {
    questions: content.questions.map((q) => ({
      ...q,
      sources:
        q.sources.length > 0
          ? q.sources
          : [{ title: by, url: 'https://example.org', sourceRetrievedOn: on }],
      verification: {
        ...q.verification,
        approvalStatus: statusOf(q),
        lastVerifiedOn: on,
        verifiedBy: by,
      },
      checklist: { ...q.checklist, answersVerified: true },
    })),
    categories: content.categories,
    schedule: { ...content.schedule, entries: currentPins(content) },
  }
}

/**
 * NOT FOR PRODUCTION. Every committed seed question is still a draft and every schedule day a prototype, which the
 * importer never publishes (ADR-0011, ADR-0014 §8). The e2e and staging databases promote them to verified so
 * Daily and Unlimited have content. Only `e2e-server.ts`, `staging-server.ts` and `content-import.ts --promote-drafts` (staging deploys, guarded) may call this.
 */
import type { loadCommittedContent } from './loadContent'

type Content = ReturnType<typeof loadCommittedContent>

export function promoteDrafts(content: Content, on: string, by: string) {
  return {
    questions: content.questions.map((q) => ({
      ...q,
      sources:
        q.sources.length > 0
          ? q.sources
          : [{ title: by, url: 'https://example.org', sourceRetrievedOn: on }],
      verification: {
        ...q.verification,
        approvalStatus: 'verified' as const,
        lastVerifiedOn: on,
        verifiedBy: by,
      },
      checklist: { ...q.checklist, answersVerified: true },
    })),
    categories: content.categories,
    schedule: {
      ...content.schedule,
      entries: Object.fromEntries(
        Object.entries(content.schedule.entries).map(([date, entry]) => [
          date,
          { ...entry, prototype: false },
        ]),
      ),
    },
  }
}

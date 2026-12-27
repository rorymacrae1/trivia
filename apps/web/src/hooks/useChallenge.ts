import type { Challenge } from '@t10/domain'
import { useApp } from './useApp'
import { useAsync } from './useAsync'

/** The friend's score to beat on this Daily (ADR-0036), or null: no link was opened, or it was for another day. */
export function useChallenge(dateKey: string | null): Challenge | null {
  const app = useApp()
  const saved = useAsync(
    async () => (dateKey ? app.progress.getChallenge() : null),
    `challenge:${dateKey ?? ''}`,
  ).data
  return saved && saved.dateKey === dateKey ? saved : null
}

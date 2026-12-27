import { useOnline } from '../hooks/useOnline'
import { Button } from './Button'
import { EmptyState } from './EmptyState'

interface Props {
  onRetry: () => void
  level?: 'h1' | 'h2'
}

/**
 * In place of a page whose data didn't arrive. It also retries by itself when the connection returns (useAsync), so
 * offline there is nothing to press here: OfflinePanel above it has the button.
 */
export function LoadFailed({ onRetry, level = 'h1' }: Props) {
  return useOnline() ? (
    <EmptyState
      level={level}
      title="Couldn't load this page"
      body="Check your connection and try again."
      action={<Button onClick={onRetry}>Try again</Button>}
    />
  ) : (
    <EmptyState
      level={level}
      title="This page needs a connection"
      body="It opens by itself when you're back online."
    />
  )
}

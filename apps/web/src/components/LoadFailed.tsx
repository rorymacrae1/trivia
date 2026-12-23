import { useOnline } from '../hooks/useOnline'
import { Button } from './Button'
import { EmptyState } from './EmptyState'

interface Props {
  onRetry: () => void
  level?: 'h1' | 'h2'
}

/** In place of a page whose data didn't arrive. It also retries by itself when the connection returns (useAsync). */
export function LoadFailed({ onRetry, level = 'h1' }: Props) {
  const online = useOnline()
  return (
    <EmptyState
      level={level}
      title={online ? "Couldn't load this page" : "You're offline"}
      body={
        online ? 'Check your connection and try again.' : 'This page needs a connection to load.'
      }
      action={<Button onClick={onRetry}>Try again</Button>}
    />
  )
}

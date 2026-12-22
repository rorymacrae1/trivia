import { useEffect } from 'react'
import { useRouteError } from 'react-router'
import { Button, LinkButton } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'

/**
 * A script that failed to load. After a deploy the hashed chunks of the old version are gone, so a tab left open
 * across one asks for a file that no longer exists (the message differs by browser).
 */
const STALE_CHUNK =
  /dynamically imported module|importing a module script failed|error loading dynamically|failed to load module script|chunkloaderror/i

export function isStaleChunkError(error: unknown): boolean {
  return error instanceof Error && STALE_CHUNK.test(`${error.name} ${error.message}`)
}

/**
 * What a route shows when it throws while loading or rendering, in place of the router's developer error page.
 * The shell around it stays, so the player can still navigate. Used as `errorElement` (ADR-0004: progress is
 * kept in storage or on the server, so a reload loses nothing already answered).
 */
export function RouteError() {
  const error = useRouteError()
  const stale = isStaleChunkError(error)
  useDocumentTitle('Something went wrong · Top 10 Trivia')
  useEffect(() => {
    // The router logs nothing once an errorElement handles it. Keep the cause for whoever reads the console.
    console.error(error)
  }, [error])

  return (
    <EmptyState
      title={stale ? 'A new version is ready' : 'Something went wrong'}
      body={
        stale
          ? 'The game was updated while this page was open. Reload to carry on. Answers you have already given are saved.'
          : 'This page hit a problem. Reload to try again. Answers you have already given are saved.'
      }
      action={
        <>
          <Button onClick={() => window.location.reload()}>Reload</Button>
          <LinkButton to="/" variant="secondary">
            Go home
          </LinkButton>
        </>
      }
    />
  )
}

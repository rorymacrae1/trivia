import { useEffect, useRef } from 'react'
import { useLocation, useRouteError } from 'react-router'
import { isStaleChunkError, reportError } from '../../app/errorTracking'
import { Button, LinkButton } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { LoadFailed } from '../../components/LoadFailed'
import { DATA_SOURCE } from '../../data/source'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useOnline } from '../../hooks/useOnline'
import { reportPage } from '../../lib/problemReport'

/**
 * What a route shows when it throws while loading or rendering, in place of the router's developer error page.
 * The shell around it stays, so the player can still navigate. Used as `errorElement` (ADR-0004: progress is
 * kept in storage or on the server, so a reload loses nothing already answered).
 */
export function RouteError() {
  const error = useRouteError()
  const online = useOnline()
  const { pathname } = useLocation()
  const stale = isStaleChunkError(error)
  useDocumentTitle('Something went wrong · Tengle')
  useEffect(() => {
    // The router logs nothing once an errorElement handles it. Keep the cause for whoever reads the console.
    console.error(error)
    reportError(error)
  }, [error])
  // The page's code was missing only for want of a connection: open it as soon as there is one.
  const missed = useRef(false)
  useEffect(() => {
    if (!stale) return
    if (!online) missed.current = true
    else if (missed.current) window.location.reload()
  }, [stale, online])
  if (stale && !online) return <LoadFailed onRetry={() => window.location.reload()} />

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
          {/* A live round has no footer, and a crash is what we most want to hear about. */}
          {DATA_SOURCE === 'api' && !stale ? (
            <LinkButton to="/report" state={{ page: reportPage(pathname) }} variant="ghost">
              Report a problem
            </LinkButton>
          ) : null}
        </>
      }
    />
  )
}

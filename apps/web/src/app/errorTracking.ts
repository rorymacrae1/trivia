import type { ErrorEvent } from '@sentry/browser'
import { analyticsUrl } from './analytics'

/**
 * Browser errors to Sentry (ADR-0023). Sentry's code is fetched only when there is an error to send, so a normal
 * visit downloads none of it. No cookie, no storage, no player id, and no ids in addresses.
 */

const DSN = import.meta.env.VITE_SENTRY_DSN
/** A page stuck in a loop can't use up the month's allowance. */
export const MAX_REPORTS = 10

/** Not faults in the game: the player's connection, and browser extensions. */
const NOISE =
  /failed to fetch|load failed|networkerror|network request failed|aborterror|resizeobserver loop/i
const STALE_CHUNK =
  /dynamically imported module|unable to preload css|importing a module script failed|error loading dynamically|failed to load module script|chunkloaderror/i
const EXTENSION = /(chrome|moz|safari-web)-extension:\/\//

/**
 * A script that failed to load. After a deploy the hashed chunks of the old version are gone, so a tab left open
 * across one asks for a file that no longer exists (the message differs by browser).
 */
export function isStaleChunkError(error: unknown): boolean {
  return error instanceof Error && STALE_CHUNK.test(`${error.name} ${error.message}`)
}

export function isWorthReporting(error: unknown): boolean {
  if (!(error instanceof Error) || isStaleChunkError(error)) return false
  return !NOISE.test(`${error.name} ${error.message}`) && !EXTENSION.test(error.stack ?? '')
}

/** Keeps the browser version and the route; drops the ids in the address and the page the player came from. */
export function scrub(event: ErrorEvent): ErrorEvent {
  const { request } = event
  if (request) {
    const agent = request.headers?.['User-Agent']
    event.request = {
      ...(request.url !== undefined && { url: analyticsUrl(request.url) }),
      ...(agent !== undefined && { headers: { 'User-Agent': agent } }),
    }
  }
  delete event.user
  return event
}

type Send = (error: unknown) => void

async function connect(dsn: string): Promise<Send> {
  const {
    BrowserClient,
    defaultStackParser,
    httpContextIntegration,
    linkedErrorsIntegration,
    makeFetchTransport,
    Scope,
  } = await import('./sentry')
  const client = new BrowserClient({
    dsn,
    environment: RELEASE.environment,
    release: RELEASE.commit,
    transport: makeFetchTransport,
    stackParser: defaultStackParser,
    integrations: [httpContextIntegration(), linkedErrorsIntegration()],
    dataCollection: { userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false },
    sendClientReports: false,
    beforeSend: scrub,
  })
  const scope = new Scope()
  scope.setClient(client)
  client.init()
  return (error) => void scope.captureException(error)
}

export function createErrorReporter(dsn: string | undefined, open = connect): Send {
  const seen = new WeakSet<Error>()
  let reports = 0
  let sender: Promise<Send> | undefined
  return (error) => {
    if (!dsn || reports >= MAX_REPORTS || !isWorthReporting(error)) return
    // The same error can arrive from React, the router and the window.
    if (seen.has(error as Error)) return
    seen.add(error as Error)
    reports++
    sender ??= open(dsn)
    sender.then(
      (send) => send(error),
      // Offline or blocked. Try again with the next error.
      () => (sender = undefined),
    )
  }
}

export const reportError = createErrorReporter(DSN)

/** Errors no component caught. */
export function watchWindow(report: Send = reportError): void {
  window.addEventListener('error', (e) => report(e.error))
  window.addEventListener('unhandledrejection', (e) => report(e.reason))
}

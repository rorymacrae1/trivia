import {
  createStackParser,
  createTransport,
  linkedErrorsIntegration,
  Scope,
  type ErrorEvent,
} from '@sentry/core'
import { nodeStackLineParser, ServerRuntimeClient } from '@sentry/core/server'
import type { Clock } from './clock'
import type { Config } from './config'

/**
 * Error tracking and alerts (ADR-0023). Everything here is also in the log; Sentry is what emails someone. Without
 * SENTRY_DSN nothing leaves the process.
 */
export interface Reporter {
  /** An unexpected error. `tags` are ids and enums of ours only: no player id, no text a player typed. */
  error(err: unknown, tags?: Record<string, string>): void
  /** A condition someone should look at that is not an exception. One Sentry issue per `key`. */
  alert(key: string, message: string, data?: Record<string, number>): void
  /** Waits briefly for reports in flight. */
  flush(): Promise<void>
}

export const silentReporter: Reporter = {
  error: () => {},
  alert: () => {},
  flush: async () => {},
}

/** The same error is sent at most once in this time, so an outage can't use up the month's allowance. */
export const REPEAT_AFTER_MS = 10 * 60_000
const MAX_REMEMBERED = 500
const FLUSH_MS = 2_000

/**
 * drizzle puts every bound value in its message ("Failed query: … params: …"): names, answers, addresses, token
 * hashes. The SQL alone is enough to find the fault.
 */
export const withoutParams = (message: string): string =>
  message.replace(/\s*\bparams:[\s\S]*$/, ' params: [removed]')

export function scrub(event: ErrorEvent): ErrorEvent {
  for (const value of event.exception?.values ?? [])
    if (value.value !== undefined) value.value = withoutParams(value.value)
  delete event.user
  delete event.server_name
  return event
}

export interface SentryReporterOptions {
  dsn: string
  environment: string
  release?: string | undefined
  clock: Clock
  fetch?: typeof fetch
}

/**
 * `@sentry/core` only: `@sentry/node` hooks into module loading and patches http and pg for tracing, which is not
 * wanted, and collects request data by default. Sentry calls core's exports internal, so its version is pinned exactly.
 */
export function createSentryReporter({
  dsn,
  environment,
  release,
  clock,
  fetch: send = fetch,
}: SentryReporterOptions): Reporter {
  const client = new ServerRuntimeClient({
    dsn,
    environment,
    ...(release !== undefined && { release }),
    platform: 'node',
    runtime: { name: 'node', version: process.version },
    stackParser: createStackParser(nodeStackLineParser()),
    integrations: [linkedErrorsIntegration()],
    dataCollection: { userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false },
    sendClientReports: false,
    beforeSend: scrub,
    transport: (options) =>
      createTransport(options, async ({ body }) => {
        const res = await send(options.url, {
          method: 'POST',
          body: body as NonNullable<RequestInit['body']>,
          signal: AbortSignal.timeout(10_000),
        })
        // Read, so the connection is released.
        await res.text()
        return {
          statusCode: res.status,
          headers: {
            'x-sentry-rate-limits': res.headers.get('x-sentry-rate-limits'),
            'retry-after': res.headers.get('retry-after'),
          },
        }
      }),
  })
  client.init()

  const sent = new Map<string, number>()
  function isRepeat(key: string): boolean {
    const now = clock.now()
    const last = sent.get(key)
    if (last !== undefined && now - last < REPEAT_AFTER_MS) return true
    if (sent.size >= MAX_REMEMBERED) sent.clear()
    sent.set(key, now)
    return false
  }

  function scopeWith(tags: Record<string, string>): Scope {
    const scope = new Scope()
    scope.setClient(client)
    scope.setTags(tags)
    return scope
  }

  return {
    error(err, tags = {}) {
      const key = err instanceof Error ? `${err.name}: ${withoutParams(err.message)}` : String(err)
      if (isRepeat(`error ${tags.route ?? tags.source ?? ''} ${key}`)) return
      scopeWith(tags).captureException(err)
    },
    alert(key, message, data = {}) {
      if (isRepeat(`alert ${key}`)) return
      const scope = scopeWith({ alert: key })
      scope.setFingerprint(['alert', key])
      scope.setExtras(data)
      scope.captureMessage(message, 'error')
    },
    async flush() {
      await client.flush(FLUSH_MS)
    },
  }
}

export function createReporter(config: Config, clock: Clock, send?: typeof fetch): Reporter {
  if (!config.SENTRY_DSN) return silentReporter
  return createSentryReporter({
    dsn: config.SENTRY_DSN,
    environment: config.DEPLOY_ENV ?? config.NODE_ENV,
    release: config.RENDER_GIT_COMMIT,
    clock,
    ...(send && { fetch: send }),
  })
}

/**
 * Vercel Web Analytics (ADR-0021). It records the address of every page view, and some addresses carry a round
 * id or a sign-in result, which belong to a player. Only the route is sent, never the ids in it.
 */

/** The address to report: the path with round ids replaced by `:id`, and no query or fragment. */
export function analyticsUrl(url: string): string {
  const parsed = new URL(url, 'https://example.invalid')
  const path = parsed.pathname
    .replace(/^\/play\/[^/]+/, '/play/:id')
    .replace(/^(\/play\/:id\/results)\/[^/]+$/, '$1/:startedAt')
  // The origin is kept as given, so the dashboard still tells the sites apart.
  return url.startsWith('/') ? path : `${parsed.origin}${path}`
}

/** What `beforeSend` gets and may return (the part of `@vercel/analytics`' event used here). */
export interface AnalyticsEvent {
  type: 'pageview' | 'event'
  url: string
}

export function beforeSend<E extends AnalyticsEvent>(event: E): E {
  return { ...event, url: analyticsUrl(event.url) }
}

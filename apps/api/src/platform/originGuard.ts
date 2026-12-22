import { createHash, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { ProblemError } from './problem'

declare module 'fastify' {
  interface FastifyContextConfig {
    /** `false` lets anyone call the route directly. Health checks alone use it: the host and the uptime check do. */
    originGuard?: false
  }
}

export const ORIGIN_HEADER = 'x-origin-secret'

const digest = (value: string) => createHash('sha256').update(value).digest()

/**
 * ADR-0024 §1: the API has its own public address, where a caller could skip the site's firewall and make up the
 * X-Forwarded-For that the per-IP limits read. The site adds a shared secret when it forwards a request
 * (apps/web/vercel.json), and anything without it is refused. Register before the rate limits.
 */
export function registerOriginGuard(app: FastifyInstance, secret: string): void {
  const expected = digest(secret)
  app.addHook('onRequest', async (request) => {
    if (request.routeOptions.config.originGuard === false) return
    const sent = request.headers[ORIGIN_HEADER]
    if (typeof sent !== 'string' || !timingSafeEqual(digest(sent), expected))
      throw new ProblemError(403, 'direct_access', 'Use the website', 'This address is private.')
  })
}

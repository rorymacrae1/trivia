import type { FastifyInstance, FastifyRequest } from 'fastify'
import rateLimit from '@fastify/rate-limit'
import { ProblemError } from './problem'

export interface RateLimitOptions {
  defaultPerMinute: number
}

export type RateLimitCheck = (request: FastifyRequest) => Promise<void>

/** ADR-0009 §4 "everything else" limit, per client IP (request.ip honours TRUST_PROXY hops). In memory per instance. */
export async function registerRateLimit(app: FastifyInstance, options: RateLimitOptions): Promise<void> {
  await app.register(rateLimit, {
    global: true,
    max: options.defaultPerMinute,
    timeWindow: 60_000,
    keyGenerator: (request) => `ip:${request.ip}`,
    errorResponseBuilder: (_request, context) =>
      new ProblemError(429, 'rate_limited', 'Too many requests', `Retry after ${context.after}.`),
  })
}

/** A named limit checked inside a handler (for example guest creation); throws 429 with Retry-After. */
export function createLimit(
  app: FastifyInstance,
  name: string,
  max: number,
  timeWindowMs: number,
  key: (request: FastifyRequest) => string,
): RateLimitCheck {
  const check = app.createRateLimit({ max, timeWindow: timeWindowMs, keyGenerator: (request) => `${name}:${key(request)}` })
  return async (request) => {
    const result = await check(request)
    if (result.isAllowed || !result.isExceeded) return
    throw new ProblemError(429, 'rate_limited', 'Too many requests', `Retry after ${result.ttlInSeconds} seconds.`, {
      'retry-after': String(result.ttlInSeconds),
    })
  }
}

import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { UsageEvent } from '@t10/contracts'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { RateLimitCheck } from '../../platform/rateLimit'
import type { Usage } from './service'

export function usageRoutes(usage: Usage, limit: RateLimitCheck): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/api/v1/usage',
      {
        schema: {
          tags: ['usage'],
          summary:
            "Add one to today's total for something used in the app (ADR-0034). Reads no session and keeps nothing " +
            'about who sent it.',
          body: UsageEvent,
          response: {
            204: z.null().describe('Counted, or an unknown question'),
            ...problemResponses([400, 503, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await limit(request)
        await usage.count(request.body)
        return reply.code(204).send(null)
      },
    )
  }
}

import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { ProblemReportRequest } from '@t10/contracts'
import type { BotCheck } from '../../platform/botCheck'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { RateLimitCheck } from '../../platform/rateLimit'
import type { Reports } from './service'

export function reportRoutes(
  reports: Reports,
  botCheck: BotCheck,
  limit: RateLimitCheck,
): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/api/v1/problem-reports',
      {
        schema: {
          tags: ['reports'],
          summary:
            'Tell us about a problem in the app (ADR-0038). Reads no session and keeps nothing about who sent it. ' +
            'Links, email addresses and hidden characters are removed. 403 bot_check_required. 422 empty_report.',
          body: ProblemReportRequest,
          response: {
            204: z.null().describe('Kept'),
            ...problemResponses([400, 422, 503, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await botCheck(request, limit)
        await reports.save(request.body)
        return reply.code(204).send(null)
      },
    )
  }
}

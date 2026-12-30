import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { drawScorecard, formatShareDate, parseScorecard } from '@t10/domain'
import { ProblemError } from '../../platform/problem'
import type { RateLimitCheck } from '../../platform/rateLimit'
import { renderPng } from './render'

/**
 * The picture a chat shows for a challenge link (ADR-0043). Everything on it is in the address: no session is read,
 * nothing is stored, and an address the app wouldn't have written is a 404. Not in the OpenAPI file: it isn't JSON.
 */
export function scorecardRoutes(limit: RateLimitCheck): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/scorecards/:date/:scores/:file',
      {
        schema: {
          hide: true,
          params: z.object({
            date: z.string().max(10),
            scores: z.string().max(9),
            file: z.string().max(64),
          }),
        },
      },
      async (request, reply) => {
        const { date, scores, file } = request.params
        const card = file.endsWith('.png') ? parseScorecard(date, scores, file.slice(0, -4)) : null
        if (!card) throw new ProblemError(404, 'not_found', 'No such scorecard')
        await limit(request)
        const png = await renderPng(
          drawScorecard({ ...card, date: formatShareDate(date), notes: [] }, 'wide'),
        )
        // The address says everything that is on it, so it never changes.
        return reply
          .header('cache-control', 'public, max-age=31536000, immutable')
          .type('image/png')
          .send(png)
      },
    )
  }
}

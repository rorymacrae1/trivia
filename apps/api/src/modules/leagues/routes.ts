import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { LeagueView, NameReportRequest } from '@t10/contracts'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { Leagues } from './service'

export function leagueRoutes(leagues: Leagues): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/league',
      {
        schema: {
          tags: ['leagues'],
          summary:
            "The player's league this season: standings by Daily points, who would go up or down, and how last season " +
            'ended (ADR-0019). Never creates a player.',
          response: { 200: LeagueView, ...problemResponses([429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return leagues.view(request, reply)
      },
    )

    app.post(
      '/api/v1/league/join',
      {
        schema: {
          tags: ['leagues'],
          summary:
            'Join leagues, showing your username to the others in your league. Idempotent. ' +
            '403 registration_required for guests; 404 leagues_off.',
          response: { 200: LeagueView, ...problemResponses([404, ...UNSAFE_PROBLEMS]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return leagues.join(request, reply)
      },
    )

    app.post(
      '/api/v1/league/name-reports',
      {
        schema: {
          tags: ['leagues'],
          summary:
            "Report a name on your league's board: its player gets a made-up one at once (ADR-0041). The same answer " +
            'when nobody in the league has that name any more. 403 registration_required for guests.',
          body: NameReportRequest,
          response: {
            204: z.null().describe('Done, or nothing to do'),
            ...problemResponses([400, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await leagues.reportName(request, reply, request.body.username)
        return reply.code(204).send(null)
      },
    )

    app.delete(
      '/api/v1/league',
      {
        schema: {
          tags: ['leagues'],
          summary: 'Leave leagues and delete your league history. Idempotent.',
          response: {
            204: z.null().describe('Left, or never joined'),
            ...problemResponses(UNSAFE_PROBLEMS),
          },
        },
      },
      async (request, reply) => {
        await leagues.leave(request, reply)
        return reply.code(204).send(null)
      },
    )
  }
}

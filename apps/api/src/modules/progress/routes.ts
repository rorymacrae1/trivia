import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { DailyToday, PlayerStats } from '@t10/contracts'
import { problemResponses } from '../../platform/problem'
import type { Progress } from './service'

export function progressRoutes(progress: Progress): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/daily/today',
      {
        schema: {
          tags: ['progress'],
          summary:
            "Today's Europe/London Daily for the player: what is published, played and scored, the streak, and " +
            'the next reset (ADR-0010 §1). Never creates a player and returns no questions.',
          response: { 200: DailyToday, ...problemResponses([429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.today(request, reply)
      },
    )

    app.get(
      '/api/v1/me/stats',
      {
        schema: {
          tags: ['progress'],
          summary:
            "The player's stats: `computeStats` (packages/domain) over finished rounds, live and imported; streaks " +
            'from live Daily rounds only (ADR-0010 §1, ADR-0009 §6). Never creates a player.',
          response: { 200: PlayerStats, ...problemResponses([429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return progress.stats(request, reply)
      },
    )
  }
}

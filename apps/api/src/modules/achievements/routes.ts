import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { Achievements, AchievementsSeen, ShownMedalsRequest } from '@t10/contracts'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { PlayerAchievements } from './service'

/** ADR-0045. All answer 404 achievements_off until ACHIEVEMENTS_ENABLED. */
export function achievementRoutes(achievements: PlayerAchievements): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/me/achievements',
      {
        schema: {
          tags: ['achievements'],
          summary:
            'What the player has earned, whether each has been shown, and how far along the totals are (ADR-0045). ' +
            'Awards anything newly earned first. Never creates a player. 404 achievements_off.',
          response: { 200: Achievements, ...problemResponses([404, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return achievements.view(request, reply)
      },
    )

    app.post(
      '/api/v1/me/achievements/seen',
      {
        schema: {
          tags: ['achievements'],
          summary:
            'Mark achievements as shown, so each is announced once, on whichever device comes first. Idempotent; ' +
            'ignores any the player has not earned. 404 achievements_off.',
          body: AchievementsSeen,
          response: {
            204: z.null().describe('Marked, or nothing to mark'),
            ...problemResponses([400, 404, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await achievements.markSeen(request, reply, request.body.ids)
        return reply.code(204).send(null)
      },
    )

    app.put(
      '/api/v1/me/medals/shown',
      {
        schema: {
          tags: ['achievements'],
          summary:
            "Choose up to three medals to show beside the player's name in private leagues, or none (ADR-0048 §8). " +
            'Replaces the last choice. 403 registration_required for guests, 422 medal_not_earned, 404 achievements_off.',
          body: ShownMedalsRequest,
          response: {
            204: z.null().describe('Saved'),
            ...problemResponses([400, 404, 422, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await achievements.showMedals(request, reply, request.body.ids)
        return reply.code(204).send(null)
      },
    )
  }
}

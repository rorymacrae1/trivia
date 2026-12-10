import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { IdempotencyHeaders, RoundParams, RoundView, StartRoundRequest } from '@t10/contracts'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { Rounds } from './service'

export function roundsRoutes(rounds: Rounds): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/api/v1/rounds',
      {
        schema: {
          tags: ['rounds'],
          summary:
            'Start a round (ADR-0010 §2). 201 new; 200 when the Daily is resumed or the Idempotency-Key replayed. ' +
            '409 daily_not_published / daily_already_played; 422 not_enough_questions / idempotency_key_reused.',
          headers: IdempotencyHeaders,
          body: StartRoundRequest,
          response: {
            200: RoundView,
            201: RoundView,
            ...problemResponses([400, 409, 422, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        const { created, view } = await rounds.start(request, reply, request.body, request.headers['idempotency-key'])
        return reply.code(created ? 201 : 200).send(view)
      },
    )

    app.get(
      '/api/v1/rounds/:id',
      {
        schema: {
          tags: ['rounds'],
          summary: "The player's round, without answers before it ends (ADR-0010 §8). 404 for anyone else.",
          params: RoundParams,
          response: { 200: RoundView, ...problemResponses([400, 404, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return rounds.get(request, reply, request.params.id)
      },
    )
  }
}

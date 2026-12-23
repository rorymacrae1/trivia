import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import {
  HistoryPage,
  HistoryQuery,
  IMPORT_MAX_BYTES,
  IdempotencyHeaders,
  ImportRequest,
  ImportResponse,
  RoundActionRequest,
  RoundParams,
  RoundResults,
  RoundView,
  StartRoundRequest,
} from '@t10/contracts'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { RoundHistory } from './history'
import { problemOf, type Rounds } from './service'

export function roundsRoutes(rounds: Rounds): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/api/v1/rounds',
      {
        schema: {
          tags: ['rounds'],
          summary:
            'Start a round (ADR-0010 §2). 201 new; 200 when the Daily is resumed or the Idempotency-Key replayed. ' +
            '409 daily_not_published / daily_already_played / catch_up_closed (ADR-0029); 422 not_enough_questions / idempotency_key_reused.',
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
        const { created, view } = await rounds.start(
          request,
          reply,
          request.body,
          request.headers['idempotency-key'],
        )
        return reply.code(created ? 201 : 200).send(view)
      },
    )

    app.get(
      '/api/v1/rounds/:id',
      {
        schema: {
          tags: ['rounds'],
          summary:
            "The player's round, without answers before it ends (ADR-0010 §8). 404 for anyone else.",
          params: RoundParams,
          response: { 200: RoundView, ...problemResponses([400, 404, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return rounds.get(request, reply, request.params.id)
      },
    )

    app.get(
      '/api/v1/rounds/:id/results',
      {
        schema: {
          tags: ['rounds'],
          summary:
            'The reveal of a finished round (ADR-0010 §8): ranking, answers, sources and the player’s own answers. ' +
            '409 round_not_finished while playing; 404 for anyone but the owner, and for abandoned rounds.',
          params: RoundParams,
          response: { 200: RoundResults, ...problemResponses([400, 404, 409, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return rounds.results(request, reply, request.params.id)
      },
    )

    app.post(
      '/api/v1/rounds/:id/actions',
      {
        schema: {
          tags: ['rounds'],
          summary:
            'Apply SUBMIT, SKIP, GOTO, FINISH or EXPIRE (ADR-0010 §3). Server-side matching and deadline with ' +
            'SUBMIT_GRACE_MS. A replayed Idempotency-Key returns the stored response. 409 stale_position / ' +
            'round_expired / round_finished carry the current round in `round`; 422 answer_too_long / ' +
            'idempotency_key_reused; 404 for anyone but the owner.',
          headers: IdempotencyHeaders,
          params: RoundParams,
          body: RoundActionRequest,
          response: {
            200: RoundView,
            ...problemResponses([400, 404, 409, 422, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        const result = await rounds.act(
          request,
          reply,
          request.params.id,
          request.body,
          request.headers['idempotency-key'],
        )
        if (result.status !== 200) throw problemOf(result)
        return RoundView.parse(result.body)
      },
    )
  }
}

export function roundHistoryRoutes(history: RoundHistory): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/me/history',
      {
        schema: {
          tags: ['rounds'],
          summary:
            "The player's finished rounds, newest first, live and imported (ADR-0010 §1). Pass `nextCursor` back " +
            'as `cursor` for the next page. Never creates a player; without a session the list is empty. ' +
            '400 invalid_cursor.',
          querystring: HistoryQuery,
          response: { 200: HistoryPage, ...problemResponses([400, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return history.page(request, reply, request.query)
      },
    )

    app.post(
      '/api/v1/me/import',
      {
        bodyLimit: IMPORT_MAX_BYTES,
        schema: {
          tags: ['rounds'],
          summary:
            "One-time import of the prototype's local history (ADR-0009 §6). Every answer is re-scored on the " +
            'server; imported rounds appear in history and stats but never in streaks, Daily attempts or ' +
            'leaderboards. Repeating an import is a no-op (`alreadyImported`). Results the server cannot store ' +
            'are listed in `rejected`.',
          headers: IdempotencyHeaders,
          body: ImportRequest,
          response: { 200: ImportResponse, ...problemResponses([400, 413, ...UNSAFE_PROBLEMS]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return history.importResults(request, reply, request.body)
      },
    )
  }
}

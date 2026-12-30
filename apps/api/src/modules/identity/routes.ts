import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import {
  MeResponse,
  NameShuffleRequest,
  NameUpdateRequest,
  PlayerExport,
  ProfileUpdateRequest,
} from '@t10/contracts'
import { ProblemError, UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { Identity } from './service'

export function identityRoutes(identity: Identity): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/me',
      {
        schema: {
          tags: ['identity'],
          summary: 'The current player, or 204 when there is no session. Never creates a player.',
          response: {
            200: MeResponse,
            204: z.null().describe('No session'),
            ...problemResponses([429]),
          },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        const session = await identity.currentSession(request, reply)
        const me = session ? await identity.me(session.playerId) : null
        if (!me) return reply.code(204).send(null)
        return me
      },
    )

    app.patch(
      '/api/v1/me/profile',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Change avatar. A write: creates a guest when there is no session (ADR-0009 §1).',
          body: ProfileUpdateRequest,
          response: {
            200: MeResponse,
            ...problemResponses([400, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return identity.updateProfile(request, reply, request.body)
      },
    )

    app.post(
      '/api/v1/me/name',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Swap the name shown in the main league, or in private leagues (ADR-0042), for another made-up one, picked ' +
            'by the server (ADR-0031). Needs a session; never creates a player.',
          body: NameShuffleRequest,
          response: { 200: MeResponse, ...problemResponses([400, 401, ...UNSAFE_PROBLEMS]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return identity.shuffleName(request, reply, request.body.league ?? 'main')
      },
    )

    app.put(
      '/api/v1/me/name',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Save a name the player typed (ADR-0041), for the main league or private ones (ADR-0042). 403 registration_required for guests, 403 made_up_names_only ' +
            'after too many reported names, 409 username_taken, 422 name_not_allowed.',
          body: NameUpdateRequest,
          response: { 200: MeResponse, ...problemResponses([400, 409, 422, ...UNSAFE_PROBLEMS]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        return identity.chooseName(
          request,
          reply,
          request.body.username,
          request.body.league ?? 'main',
        )
      },
    )

    app.get(
      '/api/v1/me/export',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Every row the player owns, as JSON (ADR-0009 §7). Needs a session; never creates a player.',
          response: { 200: PlayerExport, ...problemResponses([401, 429]) },
        },
      },
      async (request, reply) => {
        reply.header('cache-control', 'no-store')
        const session = await identity.currentSession(request, reply)
        if (!session) throw new ProblemError(401, 'no_session', 'No session')
        reply.header('content-disposition', 'attachment; filename="tengle-export.json"')
        return identity.exportData(session.playerId)
      },
    )

    app.delete(
      '/api/v1/me',
      {
        schema: {
          tags: ['identity'],
          summary:
            'Hard-delete the player and every row they own; clear the cookie. Idempotent; never creates a player.',
          response: {
            204: z.null().describe('Deleted, or no session'),
            ...problemResponses(UNSAFE_PROBLEMS),
          },
        },
      },
      async (request, reply) => {
        await identity.deletePlayer(request, reply)
        return reply.code(204).send(null)
      },
    )

    app.delete(
      '/api/v1/session',
      {
        schema: {
          tags: ['identity'],
          summary: 'Log out: revoke the current session and clear the cookie. Idempotent.',
          response: {
            204: z.null().describe('Session revoked or absent'),
            ...problemResponses(UNSAFE_PROBLEMS),
          },
        },
      },
      async (request, reply) => {
        await identity.logout(request, reply)
        return reply.code(204).send(null)
      },
    )
  }
}

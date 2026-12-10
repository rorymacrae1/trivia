import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { MeResponse } from '@t10/contracts'
import type { Identity } from './service'

export function identityRoutes(identity: Identity): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/api/v1/me',
      {
        schema: {
          tags: ['identity'],
          summary: 'The current player, or 204 when there is no session. Never creates a player.',
          response: { 200: MeResponse, 204: z.null().describe('No session') },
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

    app.delete(
      '/api/v1/session',
      {
        schema: {
          tags: ['identity'],
          summary: 'Log out: revoke the current session and clear the cookie. Idempotent.',
          response: { 204: z.null().describe('Session revoked or absent') },
        },
      },
      async (request, reply) => {
        await identity.logout(request, reply)
        return reply.code(204).send(null)
      },
    )
  }
}

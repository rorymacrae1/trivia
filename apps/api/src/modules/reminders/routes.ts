import { z } from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { ReminderRemove, ReminderRequest } from '@t10/contracts'
import { UNSAFE_PROBLEMS, problemResponses } from '../../platform/problem'
import type { Reminders } from './service'

/** ADR-0028. Both answer 404 reminders_off until the VAPID keys are set. */
export function reminderRoutes(reminders: Reminders): FastifyPluginAsyncZod {
  return async (app) => {
    app.put(
      '/api/v1/me/reminder',
      {
        schema: {
          tags: ['reminders'],
          summary:
            "Remind this browser of the Daily at a London hour, by web push, until it's finished. Never creates a " +
            'player: 401 no_session. 422 bad_endpoint unless the address is a browser push service. 404 reminders_off.',
          body: ReminderRequest,
          response: {
            204: z.null().describe('Saved'),
            ...problemResponses([401, 404, 422, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await reminders.save(request, reply, request.body)
        return reply.code(204).send(null)
      },
    )

    app.delete(
      '/api/v1/me/reminder',
      {
        schema: {
          tags: ['reminders'],
          summary: "Stop this browser's Daily reminder. Idempotent. 404 reminders_off.",
          body: ReminderRemove,
          response: {
            204: z.null().describe('Stopped, or never set'),
            ...problemResponses([401, 404, ...UNSAFE_PROBLEMS]),
          },
        },
      },
      async (request, reply) => {
        await reminders.remove(request, reply, request.body)
        return reply.code(204).send(null)
      },
    )
  }
}

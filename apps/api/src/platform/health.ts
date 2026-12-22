import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { HealthResponse, ReadyResponse } from '@t10/contracts'
import { checkDatabase, expectedMigrationCount, isReady } from './db'

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  const expectedMigrations = app.database ? expectedMigrationCount() : 0
  app.get(
    '/healthz',
    {
      logLevel: 'warn',
      config: { rateLimit: false, originGuard: false },
      schema: {
        tags: ['platform'],
        summary: 'Liveness: the process is up',
        response: { 200: HealthResponse },
      },
    },
    async () => ({ status: 'ok' as const }),
  )

  // Public body is status only; the reason goes to the log.
  app.get(
    '/readyz',
    {
      logLevel: 'warn',
      config: { rateLimit: false, originGuard: false },
      schema: {
        tags: ['platform'],
        summary: 'Readiness: dependencies reachable',
        response: { 200: ReadyResponse, 503: ReadyResponse },
      },
    },
    async (request, reply) => {
      if (!app.database) return { status: 'ready' as const }
      const database = await checkDatabase(app.database.pool, expectedMigrations)
      if (database.status === 'down') request.log.warn({ database }, 'readyz: database unreachable')
      if (database.status === 'permission_denied')
        request.log.error({ database }, 'readyz: database role cannot read the migration journal')
      if (isReady(database)) return { status: 'ready' as const }
      if (database.status === 'ok')
        request.log.warn({ database }, 'readyz: migrations behind this build')
      return reply.code(503).send({ status: 'not_ready' as const })
    },
  )
}

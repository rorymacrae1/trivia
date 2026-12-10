import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { HealthResponse, ReadyResponse } from '@t10/contracts'
import { checkDatabase, expectedMigrationCount, isReady } from './db'

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  const expectedMigrations = app.database ? expectedMigrationCount() : 0
  app.get(
    '/healthz',
    {
      logLevel: 'warn',
      schema: {
        tags: ['platform'],
        summary: 'Liveness: the process is up',
        response: { 200: HealthResponse },
      },
    },
    async () => ({ status: 'ok' as const }),
  )

  app.get(
    '/readyz',
    {
      logLevel: 'warn',
      schema: {
        tags: ['platform'],
        summary: 'Readiness: dependencies reachable',
        response: { 200: ReadyResponse, 503: ReadyResponse },
      },
    },
    async (_request, reply) => {
      if (!app.database) {
        return { status: 'ready' as const, checks: { database: { status: 'not_configured' as const } } }
      }
      const database = await checkDatabase(app.database.pool, expectedMigrations)
      if (database.status === 'down') app.log.warn('readyz: database unreachable')
      if (database.status === 'permission_denied') app.log.error('readyz: database role cannot read the migration journal')
      if (isReady(database)) return { status: 'ready' as const, checks: { database } }
      return reply.code(503).send({ status: 'not_ready' as const, checks: { database } })
    },
  )
}

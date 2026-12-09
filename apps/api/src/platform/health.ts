import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { HealthResponse, ReadyResponse } from '@t10/contracts'

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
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
        response: { 200: ReadyResponse },
      },
    },
    async () => ({ status: 'ready' as const, checks: { database: { status: 'not_configured' as const } } }),
  )
}

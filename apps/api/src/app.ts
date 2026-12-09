import { randomUUID } from 'node:crypto'
import Fastify, { type FastifyInstance } from 'fastify'
import swagger from '@fastify/swagger'
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod'
import type { Config } from './platform/config'
import { ControllableClock, systemClock, type Clock } from './platform/clock'
import { loggerOptions, type LogStream } from './platform/logger'
import { registerProblemHandlers } from './platform/problem'
import { healthRoutes } from './platform/health'
import { testClockRoutes } from './platform/testClock'
import { createDatabase, type Database } from './platform/db'

declare module 'fastify' {
  interface FastifyInstance {
    clock: Clock
    /** Null when DATABASE_URL is unset (dev/test only; required in production). */
    database: Database | null
  }
}

export interface BuildAppOptions {
  config: Config
  clock?: Clock
  logStream?: LogStream
  logger?: boolean
}

export const API_VERSION = '0.1.0'

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options
  const testClockEnabled = config.ENABLE_TEST_CLOCK && config.NODE_ENV !== 'production'
  const baseClock = options.clock ?? systemClock
  const clock = testClockEnabled ? new ControllableClock(baseClock) : baseClock

  const app = Fastify({
    logger: options.logger === false ? false : loggerOptions(config, options.logStream),
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 16 * 1024,
    genReqId: () => randomUUID(),
  }).withTypeProvider<ZodTypeProvider>()

  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  app.decorate('clock', clock)
  const database = config.DATABASE_URL
    ? createDatabase({
        url: config.DATABASE_URL,
        poolMax: config.DATABASE_POOL_MAX,
        onPoolError: (err) => app.log.error({ err }, 'idle database client error'),
      })
    : null
  app.decorate('database', database)
  app.addHook('onClose', async () => {
    await database?.pool.end()
  })
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id)
  })
  registerProblemHandlers(app)

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'Top 10 Trivia API', version: API_VERSION },
    },
    transform: jsonSchemaTransform,
  })

  await app.register(healthRoutes)
  if (clock instanceof ControllableClock) await app.register(testClockRoutes(clock))

  return app
}

import { randomUUID } from 'node:crypto'
import Fastify, { type FastifyInstance } from 'fastify'
import swagger from '@fastify/swagger'
import {
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod'
import { sessionTokenPepper, type Config } from './platform/config'
import { ControllableClock, systemClock, type Clock } from './platform/clock'
import { loggerOptions, type LogStream } from './platform/logger'
import { problemJsonResponses, registerProblemHandlers } from './platform/problem'
import { healthRoutes } from './platform/health'
import { testClockRoutes } from './platform/testClock'
import { createDatabase, type Database } from './platform/db'
import { registerCsrfGuard } from './platform/csrf'
import { createKeyedLimit, createLimit, registerRateLimit } from './platform/rateLimit'
import { createIdentity, identityRoutes, type Identity } from './modules/identity'
import { createRounds, roundsRoutes } from './modules/rounds'
import type { Rounds } from './modules/rounds/service'
import { PLAYER_DATA } from './playerData'

declare module 'fastify' {
  interface FastifyInstance {
    clock: Clock
    /** Null when DATABASE_URL is unset (dev/test only; required in production). */
    database: Database | null
    identity: Identity
    rounds: Rounds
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
  const testClockEnabled =
    config.ENABLE_TEST_CLOCK && (config.NODE_ENV === 'development' || config.NODE_ENV === 'test')
  const baseClock = options.clock ?? systemClock
  const clock = testClockEnabled ? new ControllableClock(baseClock) : baseClock

  const app = Fastify({
    logger: options.logger === false ? false : loggerOptions(config, options.logStream),
    // Trust exactly TRUST_PROXY hops, so request.ip is the address the outermost trusted proxy saw.
    trustProxy:
      config.TRUST_PROXY > 0 ? (_address: string, hop: number) => hop < config.TRUST_PROXY : false,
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
    transformObject: (doc) =>
      'openapiObject' in doc
        ? problemJsonResponses(jsonSchemaTransformObject(doc))
        : doc.swaggerObject,
  })

  await registerRateLimit(app, { defaultPerMinute: config.RATE_LIMIT_DEFAULT_PER_MINUTE })
  registerCsrfGuard(app, config.PUBLIC_ORIGIN)

  const identity = createIdentity({
    database,
    clock,
    pepper: sessionTokenPepper(config),
    guestCreateLimit: createLimit(
      app,
      'guest-create',
      config.RATE_LIMIT_GUEST_CREATE_PER_HOUR,
      3_600_000,
      (r) => r.ip,
    ),
    profileUpdateLimit: createKeyedLimit(
      app,
      'profile-update',
      config.RATE_LIMIT_PROFILE_UPDATE_PER_HOUR,
      3_600_000,
    ),
    playerData: PLAYER_DATA,
  })
  app.decorate('identity', identity)
  const rounds = createRounds({
    database,
    clock,
    identity,
    startLimit: createKeyedLimit(
      app,
      'round-start',
      config.RATE_LIMIT_ROUND_START_PER_MINUTE,
      60_000,
    ),
    actionLimit: createKeyedLimit(
      app,
      'round-action',
      config.RATE_LIMIT_ROUND_ACTION_PER_MINUTE,
      60_000,
    ),
    submitGraceMs: config.SUBMIT_GRACE_MS,
  })
  app.decorate('rounds', rounds)
  // ADR-0010 §4 sweeper. One pass at a time per instance; instances coordinate through SKIP LOCKED.
  if (database && config.ROUND_SWEEP_INTERVAL_MS > 0) {
    let inFlight: Promise<void> | null = null
    const timer = setInterval(() => {
      if (inFlight) return
      inFlight = rounds
        .sweep()
        .then((finalised) => {
          if (finalised > 0) app.log.info({ finalised }, 'rounds swept')
        })
        .catch((err: unknown) => {
          app.log.error({ err }, 'round sweep failed')
        })
        .finally(() => {
          inFlight = null
        })
    }, config.ROUND_SWEEP_INTERVAL_MS)
    timer.unref()
    app.addHook('onClose', async () => {
      clearInterval(timer)
      await inFlight
    })
  }

  await app.register(healthRoutes)
  await app.register(identityRoutes(identity))
  await app.register(roundsRoutes(rounds))
  if (clock instanceof ControllableClock) await app.register(testClockRoutes(clock))

  return app
}

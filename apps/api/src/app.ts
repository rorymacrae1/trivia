import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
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
import { createTurnstileCheck, noBotCheck } from './platform/botCheck'
import { registerOriginGuard } from './platform/originGuard'
import { createKeyedLimit, createLimit, registerRateLimit } from './platform/rateLimit'
import { startTicker } from './platform/ticker'
import { createReporter, type Reporter } from './platform/reporter'
import { createLatencyMonitor, recordLatency, WINDOW_MS } from './platform/latency'
import { contentRoutes, createQuestionLoader, dailyDaysAhead } from './modules/content'
import { createBrevoSender } from './platform/email'
import {
  createAppleSignIn,
  createEmailCodes,
  createGoogleSignIn,
  createIdentity,
  deleteExpiredSessions,
  deleteInactiveGuests,
  deleteOldEmailCodes,
  identityRoutes,
  signInRoutes,
  type Identity,
  type RetentionPolicy,
} from './modules/identity'
import {
  achievementRoutes,
  awardAchievements,
  awardAfterRound,
  awardPastPlay,
  createAchievements,
  shownMedalsOf,
} from './modules/achievements'
import {
  createLeagues,
  createPrivateLeagues,
  deleteEmptyPrivateLeagues,
  leagueRoutes,
  placeAfterRound,
  privateLeagueRoutes,
  settleLeagues,
} from './modules/leagues'
import { createJobs, purgeFailedJobs, type Jobs } from './modules/jobs'
import {
  createProgress,
  dailyProgressFinaliser,
  progressRoutes,
  reconcileScoreBuckets,
  reconcileStreaks,
} from './modules/progress'
import {
  createRoundHistory,
  createRounds,
  describeFinishedRound,
  roundHistoryRoutes,
  roundsRoutes,
  type Rounds,
} from './modules/rounds'
import { PLAYER_DATA } from './playerData'
import {
  createReminders,
  reminderRoutes,
  sendDueReminders,
  webPushSender,
  type PushSend,
} from './modules/reminders'
import { createUsage, usageRoutes } from './modules/usage'
import { scorecardRoutes } from './modules/scorecard'
import { createReports, deleteOldReports, reportRoutes } from './modules/reports'

declare module 'fastify' {
  interface FastifyInstance {
    clock: Clock
    /** Null when DATABASE_URL is unset (dev/test only; required in production). */
    database: Database | null
    identity: Identity
    rounds: Rounds
    jobs: Jobs
    reporter: Reporter
  }
}

export interface BuildAppOptions {
  config: Config
  clock?: Clock
  logStream?: LogStream
  logger?: boolean
  /** Calls to Google's and Apple's token endpoints, the email vendor and the bot check; tests replace it. */
  signInFetch?: typeof fetch
  /** Replaces Sentry in tests (ADR-0023). */
  reporter?: Reporter
  /** Replaces web push in tests (ADR-0028). Used only when reminders are on. */
  pushSend?: PushSend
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
  const reporter = options.reporter ?? createReporter(config, systemClock)
  app.decorate('reporter', reporter)
  // Registered first, so it runs last: reports made while closing are sent too.
  app.addHook('onClose', () => reporter.flush())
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
  registerProblemHandlers(app, reporter)
  const latency = createLatencyMonitor()
  if (config.ALERT_SLOW_P95_MS > 0) recordLatency(app, latency)

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'Tengle API', version: API_VERSION },
    },
    transform: jsonSchemaTransform,
    transformObject: (doc) =>
      'openapiObject' in doc
        ? problemJsonResponses(jsonSchemaTransformObject(doc))
        : doc.swaggerObject,
  })

  if (config.ORIGIN_SECRET) registerOriginGuard(app, config.ORIGIN_SECRET)
  else if (config.NODE_ENV === 'production')
    app.log.warn('ORIGIN_SECRET is not set: anyone can call this API directly (ADR-0024)')
  await registerRateLimit(app, { defaultPerMinute: config.RATE_LIMIT_DEFAULT_PER_MINUTE })
  registerCsrfGuard(app, config.PUBLIC_ORIGIN)

  const outbound = options.signInFetch ? { fetch: options.signInFetch } : {}
  const { TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY } = config
  const botCheck =
    TURNSTILE_SITE_KEY && TURNSTILE_SECRET_KEY
      ? createTurnstileCheck({
          siteKey: TURNSTILE_SITE_KEY,
          secretKey: TURNSTILE_SECRET_KEY,
          reporter,
          ...outbound,
        })
      : noBotCheck

  const identity = createIdentity({
    database,
    clock,
    botCheck,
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

  // ADR-0015 background jobs. Handlers are wired here, so no module imports the queue.
  const retention: RetentionPolicy = {
    sessionGraceDays: config.RETENTION_SESSION_GRACE_DAYS,
    inactiveGuestDays: config.RETENTION_INACTIVE_GUEST_DAYS,
    batchSize: config.RETENTION_BATCH_SIZE,
  }
  // ADR-0028: Daily reminders, on when all three VAPID settings are set (the config checks all or none).
  const vapid =
    config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY && config.VAPID_SUBJECT
      ? {
          publicKey: config.VAPID_PUBLIC_KEY,
          privateKey: config.VAPID_PRIVATE_KEY,
          subject: config.VAPID_SUBJECT,
        }
      : null
  const pushSend = vapid ? (options.pushSend ?? webPushSender(vapid)) : null
  const jobs = createJobs({
    database,
    clock,
    log: app.log,
    onFailed: (err, kind) => reporter.error(err, { source: `job ${kind}` }),
    batchSize: config.JOB_BATCH_SIZE,
    handlers: {
      round_finished: async (j, { db }) => {
        const roundId = (j.payload as { roundId?: unknown }).roundId
        if (typeof roundId !== 'string') throw new Error('round_finished without a roundId')
        // Logged by the runner until analytics forwarding exists (M8, ADR-0008 §9).
        return (await describeFinishedRound(db, roundId)) ?? { skipped: 'round not found' }
      },
      'retention.sessions': async (_j, { db, now }) => ({
        sessionsDeleted: (await deleteExpiredSessions(db, now, retention)).deleted,
      }),
      'retention.guests': async (_j, { db, now }) => ({
        guestsDeleted: (await deleteInactiveGuests(db, now, retention)).deleted,
      }),
      'retention.email_codes': async (_j, { db, now }) => ({
        emailCodesDeleted: (await deleteOldEmailCodes(db, now, retention)).deleted,
      }),
      'retention.problem_reports': (_j, { db, now }) => deleteOldReports(db, now),
      'round_action.partitions': async (_j, { db, now }) => {
        const res = await db.execute<{ created: number }>(
          sql`select t10_create_round_action_partitions(${new Date(now)}, 9) as created`,
        )
        return { partitionsCreated: res.rows[0]?.created ?? 0 }
      },
      'progress.reconcile_buckets': (_j, { db, now }) => reconcileScoreBuckets(db, now),
      'progress.reconcile_streaks': (_j, { db, now }) => reconcileStreaks(db, now),
      'league.place': async (j, { db, now }) => {
        const roundId = (j.payload as { roundId?: unknown }).roundId
        if (typeof roundId !== 'string') throw new Error('league.place without a roundId')
        return placeAfterRound(db, roundId, now, config.LEAGUE_TIERS_OPEN)
      },
      'achievements.award': async (j, { db }) => {
        // Turned off since the round finished. The next check after it is back on catches up.
        if (!config.ACHIEVEMENTS_ENABLED) return { skipped: 'achievements off' }
        const roundId = (j.payload as { roundId?: unknown }).roundId
        if (typeof roundId !== 'string') throw new Error('achievements.award without a roundId')
        return awardAfterRound(db, roundId)
      },
      'achievements.award_past': (_j, { db }) =>
        config.ACHIEVEMENTS_ENABLED
          ? awardPastPlay(db)
          : Promise.resolve({ skipped: 'achievements off' }),
      'league.settle': async (_j, { db, now }) => {
        const settled = await settleLeagues(
          db,
          now,
          config.LEAGUE_TIERS_OPEN,
          async (playerIds) => {
            if (!config.ACHIEVEMENTS_ENABLED) return
            for (const id of playerIds) await awardAchievements(db, id)
          },
        )
        if (settled.scoresHeld > 0)
          reporter.alert('league-review', 'League scores are waiting for review', {
            held: settled.scoresHeld,
          })
        if (settled.tiersCanOpen)
          reporter.alert('league-tiers', 'Enough people play to open the leagues above Bronze')
        return settled
      },
      'retention.private_leagues': (_j, { db }) => deleteEmptyPrivateLeagues(db),
      'jobs.purge_failed': purgeFailedJobs,
      'reminders.send': (_j, { db, now }) =>
        pushSend
          ? sendDueReminders(db, now, pushSend)
          : Promise.resolve({ skipped: 'reminders off' }),
      'content.daily_horizon': async (_j, { db, now }) => {
        const daysAhead = await dailyDaysAhead(db, now)
        if (daysAhead < config.ALERT_MIN_DAILY_DAYS) {
          app.log.error({ daysAhead }, 'daily schedule is running out')
          reporter.alert('daily-schedule', 'The Daily schedule is running out', { daysAhead })
        }
        return { daysAhead }
      },
    },
    periodic: [
      { name: 'retention.sessions', every: 'day' },
      { name: 'retention.guests', every: 'month' },
      { name: 'retention.email_codes', every: 'hour' },
      { name: 'retention.problem_reports', every: 'day' },
      { name: 'retention.private_leagues', every: 'day' },
      { name: 'round_action.partitions', every: 'week' },
      { name: 'progress.reconcile_buckets', every: 'day' },
      { name: 'progress.reconcile_streaks', every: 'day' },
      { name: 'jobs.purge_failed', every: 'day' },
      ...(config.ALERT_MIN_DAILY_DAYS > 0
        ? [{ name: 'content.daily_horizon', every: 'day' } as const]
        : []),
      ...(config.LEAGUES_ENABLED ? [{ name: 'league.settle', every: 'ten-minutes' } as const] : []),
      ...(config.ACHIEVEMENTS_ENABLED
        ? [{ name: 'achievements.award_past', every: 'week' } as const]
        : []),
      ...(pushSend ? [{ name: 'reminders.send', every: 'hour' } as const] : []),
    ],
  })
  app.decorate('jobs', jobs)

  // One question cache for play, history and stats.
  const loadQuestions = createQuestionLoader()
  const rounds = createRounds({
    database,
    loadQuestions,
    clock,
    identity,
    // ADR-0010 §5, in the finishing transaction: Daily progress and streak, then the outbox event.
    finalisers: [
      dailyProgressFinaliser(clock),
      (tx, finished) =>
        jobs.enqueue(tx, {
          kind: 'round_finished',
          payload: { roundId: finished.roundId },
          dedupeKey: `round_finished:${finished.roundId}`,
        }),
      // ADR-0019 §5: a place in this week's league, after the round has committed, so a league can't fail a round.
      async (tx, finished) => {
        if (!config.LEAGUES_ENABLED || finished.mode !== 'daily') return
        await jobs.enqueue(tx, {
          kind: 'league.place',
          payload: { roundId: finished.roundId },
          dedupeKey: `league.place:${finished.roundId}`,
        })
      },
      // ADR-0045: after the round has committed too, so an achievement can't slow or fail a round.
      async (tx, finished) => {
        if (!config.ACHIEVEMENTS_ENABLED) return
        await jobs.enqueue(tx, {
          kind: 'achievements.award',
          payload: { roundId: finished.roundId },
          dedupeKey: `achievements.award:${finished.roundId}`,
        })
      },
    ],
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
  const history = createRoundHistory({
    database,
    clock,
    identity,
    loadQuestions,
    importLimit: createKeyedLimit(app, 'import', config.RATE_LIMIT_IMPORT_PER_DAY, 86_400_000),
  })
  const progress = createProgress({
    database,
    clock,
    identity,
    rounds,
    history,
    minCohort: config.DISTRIBUTION_MIN_COHORT,
  })
  // ADR-0041: one allowance per player for reports, across both kinds of league.
  const nameReportLimit = createKeyedLimit(
    app,
    'name-report',
    config.RATE_LIMIT_NAME_REPORT_PER_DAY,
    86_400_000,
  )
  const leagues = createLeagues({
    database,
    clock,
    identity,
    enabled: config.LEAGUES_ENABLED,
    tiersOpen: config.LEAGUE_TIERS_OPEN,
    nameReportLimit,
  })
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PUBLIC_ORIGIN } = config
  const { APPLE_SERVICES_ID, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY } = config
  const { BREVO_API_KEY, EMAIL_FROM } = config
  const google =
    GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && PUBLIC_ORIGIN
      ? createGoogleSignIn({
          clientId: GOOGLE_CLIENT_ID,
          clientSecret: GOOGLE_CLIENT_SECRET,
          publicOrigin: PUBLIC_ORIGIN,
          clock,
          ...outbound,
        })
      : null
  const apple =
    APPLE_SERVICES_ID && APPLE_TEAM_ID && APPLE_KEY_ID && APPLE_PRIVATE_KEY && PUBLIC_ORIGIN
      ? createAppleSignIn({
          clientId: APPLE_SERVICES_ID,
          key: { teamId: APPLE_TEAM_ID, keyId: APPLE_KEY_ID, privateKey: APPLE_PRIVATE_KEY },
          publicOrigin: PUBLIC_ORIGIN,
          clock,
          ...outbound,
        })
      : null
  const email =
    BREVO_API_KEY && EMAIL_FROM
      ? createEmailCodes({
          database,
          clock,
          pepper: sessionTokenPepper(config),
          send: createBrevoSender({
            apiKey: BREVO_API_KEY,
            from: { name: 'Tengle', email: EMAIL_FROM },
            ...outbound,
          }),
        })
      : null
  const perIp = (name: string) =>
    createLimit(app, name, config.RATE_LIMIT_SIGN_IN_PER_HOUR, 3_600_000, (r) => r.ip)

  const onTickError = (source: string) => (err: unknown) => reporter.error(err, { source })
  // Stage 1 (ADR-0012 §6): sweeper and jobs run in this process. Instances coordinate through SKIP LOCKED.
  if (database) {
    startTicker(
      app,
      'round sweep',
      config.ROUND_SWEEP_INTERVAL_MS,
      async () => {
        const finalised = await rounds.sweep()
        if (finalised > 0) app.log.info({ finalised }, 'rounds swept')
      },
      onTickError('round sweep'),
    )
    startTicker(
      app,
      'jobs',
      config.JOB_POLL_INTERVAL_MS,
      async () => {
        await jobs.schedulePeriodic()
        await jobs.runDue()
      },
      onTickError('jobs'),
    )
  }
  if (config.ALERT_SLOW_P95_MS > 0)
    startTicker(app, 'latency', WINDOW_MS, async () => {
      const window = latency.take()
      if (!window || window.p95Ms < config.ALERT_SLOW_P95_MS) return
      app.log.error({ ...window }, 'answers are slow')
      reporter.alert('slow-answers', 'The API is answering slowly', { ...window })
    })

  await app.register(healthRoutes)
  await app.register(identityRoutes(identity))
  await app.register(
    signInRoutes({
      identity,
      botCheck,
      botCheckKey: botCheck === noBotCheck ? null : (TURNSTILE_SITE_KEY ?? null),
      providers: { google, apple },
      leagues: config.LEAGUES_ENABLED,
      leagueTiers: config.LEAGUE_TIERS_OPEN,
      achievements: config.ACHIEVEMENTS_ENABLED,
      reminderKey: vapid?.publicKey ?? null,
      limit: perIp('sign-in'),
      email,
      emailLimit: perIp('email-start'),
      // Several tries at one code is normal, so checking has its own allowance.
      verifyLimit: perIp('email-verify'),
    }),
  )
  await app.register(contentRoutes(database))
  await app.register(roundsRoutes(rounds))
  await app.register(roundHistoryRoutes(history))
  await app.register(progressRoutes(progress))
  await app.register(leagueRoutes(leagues))
  await app.register(
    achievementRoutes(
      createAchievements({ database, clock, identity, enabled: config.ACHIEVEMENTS_ENABLED }),
    ),
  )
  await app.register(
    privateLeagueRoutes(
      createPrivateLeagues({
        database,
        clock,
        identity,
        enabled: config.LEAGUES_ENABLED,
        tiersOpen: config.LEAGUE_TIERS_OPEN,
        nameReportLimit,
        shownMedals: config.ACHIEVEMENTS_ENABLED ? shownMedalsOf : undefined,
      }),
    ),
  )
  await app.register(
    reminderRoutes(createReminders({ database, clock, identity, enabled: vapid !== null })),
  )
  await app.register(
    usageRoutes(
      createUsage({ database, clock }),
      createLimit(app, 'usage', config.RATE_LIMIT_USAGE_PER_MINUTE, 60_000, (r) => r.ip),
    ),
  )
  await app.register(
    reportRoutes(
      createReports({ database, clock }),
      botCheck,
      createLimit(
        app,
        'problem-report',
        config.RATE_LIMIT_PROBLEM_REPORT_PER_HOUR,
        3_600_000,
        (r) => r.ip,
      ),
    ),
  )
  await app.register(
    scorecardRoutes(
      createLimit(app, 'scorecard', config.RATE_LIMIT_SCORECARD_PER_MINUTE, 60_000, (r) => r.ip),
    ),
  )
  if (clock instanceof ControllableClock) await app.register(testClockRoutes(clock))

  return app
}

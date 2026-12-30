import { createPrivateKey } from 'node:crypto'
import { z } from 'zod'

const SENTRY_EU_DSN = /^https:\/\/[^@/]+@[^/]+\.ingest\.de\.sentry\.io\/\d+$/
/** A P-256 private key in PEM, which is what Apple's .p8 file holds. */
function isP256Key(pem: string): boolean {
  try {
    const key = createPrivateKey(pem)
    return key.asymmetricKeyDetails?.namedCurve === 'prime256v1'
  } catch {
    return false
  }
}

const APPLE_KEYS = [
  'APPLE_SERVICES_ID',
  'APPLE_TEAM_ID',
  'APPLE_KEY_ID',
  'APPLE_PRIVATE_KEY',
] as const

const ConfigSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5318),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // Proxy hops in front of the API (0 = none). Never `true`: that trusts a client-supplied X-Forwarded-For.
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    PUBLIC_ORIGIN: z.url().optional(),
    // ADR-0024 §1: the secret the site adds to every request it forwards. When set, requests without it are refused.
    ORIGIN_SECRET: z.string().min(32).optional(),
    // ADR-0024 §2: Cloudflare Turnstile before a guest is created and before sign-in. On when both are set.
    TURNSTILE_SITE_KEY: z.string().min(1).optional(),
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    ENABLE_TEST_CLOCK: z.stringbool().default(false),
    // Set to `staging` on the staging deploy (render.yaml). Gates settings that production must refuse.
    DEPLOY_ENV: z.string().optional(),
    // ADR-0017 §10: finishers needed before the Daily score curve shows. Lowering it below 50 is staging-only,
    // because with a handful of players the counts would reveal each player's exact score.
    DISTRIBUTION_MIN_COHORT: z.coerce.number().int().min(1).max(50).default(50),
    // ADR-0023: error tracking and alerts. Off when unset. Only Sentry's EU region is accepted (ADR-0009 §7).
    SENTRY_DSN: z
      .url()
      .refine(
        (v) => SENTRY_EU_DSN.test(v),
        'must be a DSN of a Sentry organisation in the EU region',
      )
      .optional(),
    // Set by Render: the deployed commit, so an error names the version it came from.
    RENDER_GIT_COMMIT: z.string().optional(),
    // Alert when 95 % of answers in a 10-minute window were not faster than this (ADR-0023 §3). 0 turns it off.
    ALERT_SLOW_P95_MS: z.coerce.number().int().min(0).default(500),
    // Alert when fewer complete Dailies than this are published after today. 0 turns it off.
    ALERT_MIN_DAILY_DAYS: z.coerce.number().int().min(0).max(60).default(14),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, 'must be a postgres:// or postgresql:// URL')
      .optional(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    // HMAC key for session token hashes (ADR-0009 §2). Changing it logs every player out.
    SESSION_TOKEN_PEPPER: z.string().min(32).optional(),
    // ADR-0009 §4 limits are estimates; tune with beta data.
    RATE_LIMIT_DEFAULT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    RATE_LIMIT_GUEST_CREATE_PER_HOUR: z.coerce.number().int().min(1).default(10),
    RATE_LIMIT_PROFILE_UPDATE_PER_HOUR: z.coerce.number().int().min(1).default(20),
    RATE_LIMIT_NAME_REPORT_PER_DAY: z.coerce.number().int().min(1).default(3),
    RATE_LIMIT_ROUND_START_PER_MINUTE: z.coerce.number().int().min(1).default(30),
    RATE_LIMIT_ROUND_ACTION_PER_MINUTE: z.coerce.number().int().min(1).default(60),
    RATE_LIMIT_IMPORT_PER_DAY: z.coerce.number().int().min(1).default(5),
    RATE_LIMIT_SIGN_IN_PER_HOUR: z.coerce.number().int().min(1).default(20),
    RATE_LIMIT_USAGE_PER_MINUTE: z.coerce.number().int().min(1).default(60),
    RATE_LIMIT_PROBLEM_REPORT_PER_HOUR: z.coerce.number().int().min(1).default(5),
    // ADR-0019 §2: Google sign-in is on when both are set. Needs PUBLIC_ORIGIN for the redirect address.
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    // ADR-0042: Facebook sign-in is on when both are set. Needs PUBLIC_ORIGIN for the redirect address.
    FACEBOOK_APP_ID: z.string().min(1).optional(),
    FACEBOOK_APP_SECRET: z.string().min(1).optional(),
    // ADR-0022 §2: Sign in with Apple is on when all four are set. The key is the .p8 file's text; a dashboard that
    // takes one line may have \n for its line breaks.
    APPLE_SERVICES_ID: z.string().min(1).optional(),
    APPLE_TEAM_ID: z.string().length(10).optional(),
    APPLE_KEY_ID: z.string().length(10).optional(),
    APPLE_PRIVATE_KEY: z
      .string()
      .transform((v) => v.replaceAll('\\n', '\n'))
      .refine(isP256Key, 'must be the PEM text of an Apple .p8 key')
      .optional(),
    // ADR-0022 §3: sign-in codes by email are on when both are set. EMAIL_FROM must be a sender verified in Brevo.
    BREVO_API_KEY: z.string().min(1).optional(),
    EMAIL_FROM: z.email().optional(),
    // ADR-0028: Daily reminders by web push, on when all three are set (`npx web-push generate-vapid-keys`).
    // VAPID_SUBJECT is a mailto: or https: contact the push services can reach.
    VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    VAPID_SUBJECT: z
      .string()
      .regex(/^(mailto:|https:\/\/)/, 'must start with mailto: or https://')
      .optional(),
    // ADR-0019: weekly leagues. Off by default; other players see the names of those who join.
    LEAGUES_ENABLED: z.stringbool().default(false),
    // ADR-0010 §3: a late SUBMIT/EXPIRE within this many ms of endsAt still scores. Estimate; tune from beta telemetry.
    SUBMIT_GRACE_MS: z.coerce.number().int().min(0).max(30_000).default(2000),
    // ADR-0010 §4 sweeper period. 0 disables it (integration tests drive sweep() directly).
    ROUND_SWEEP_INTERVAL_MS: z.coerce.number().int().min(0).max(3_600_000).default(60_000),
    // ADR-0015 §5 job loop: poll period (0 disables; integration tests drive passes directly) and claim batch.
    JOB_POLL_INTERVAL_MS: z.coerce.number().int().min(0).max(3_600_000).default(5_000),
    JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1_000).default(10),
    // ADR-0009 §7 retention. Sessions: expiry or revocation + 1 day. Guests: 400 days without session use.
    RETENTION_SESSION_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(1),
    RETENTION_INACTIVE_GUEST_DAYS: z.coerce.number().int().min(400).default(400),
    RETENTION_BATCH_SIZE: z.coerce.number().int().min(1).max(10_000).default(1000),
  })
  .refine(
    (c) =>
      c.DISTRIBUTION_MIN_COHORT === 50 || c.NODE_ENV !== 'production' || c.DEPLOY_ENV === 'staging',
    {
      path: ['DISTRIBUTION_MIN_COHORT'],
      message:
        'below 50 is allowed only outside production or with DEPLOY_ENV=staging (ADR-0017 §10)',
    },
  )
  .refine((c) => c.NODE_ENV !== 'production' || c.DATABASE_URL !== undefined, {
    path: ['DATABASE_URL'],
    message: 'DATABASE_URL is required when NODE_ENV=production',
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.SESSION_TOKEN_PEPPER !== undefined, {
    path: ['SESSION_TOKEN_PEPPER'],
    message: 'SESSION_TOKEN_PEPPER is required when NODE_ENV=production',
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.PUBLIC_ORIGIN !== undefined, {
    path: ['PUBLIC_ORIGIN'],
    message: 'PUBLIC_ORIGIN is required when NODE_ENV=production',
  })
  .refine((c) => (c.GOOGLE_CLIENT_ID === undefined) === (c.GOOGLE_CLIENT_SECRET === undefined), {
    path: ['GOOGLE_CLIENT_SECRET'],
    message: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set together or not at all',
  })
  .refine((c) => (c.FACEBOOK_APP_ID === undefined) === (c.FACEBOOK_APP_SECRET === undefined), {
    path: ['FACEBOOK_APP_SECRET'],
    message: 'FACEBOOK_APP_ID and FACEBOOK_APP_SECRET are set together or not at all',
  })
  .refine((c) => new Set(APPLE_KEYS.map((k) => c[k] === undefined)).size === 1, {
    path: ['APPLE_SERVICES_ID'],
    message: `${APPLE_KEYS.join(', ')} are set together or not at all`,
  })
  .refine((c) => (c.TURNSTILE_SITE_KEY === undefined) === (c.TURNSTILE_SECRET_KEY === undefined), {
    path: ['TURNSTILE_SECRET_KEY'],
    message: 'TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set together or not at all',
  })
  .refine((c) => (c.BREVO_API_KEY === undefined) === (c.EMAIL_FROM === undefined), {
    path: ['EMAIL_FROM'],
    message: 'BREVO_API_KEY and EMAIL_FROM are set together or not at all',
  })
  .refine(
    (c) =>
      [c.GOOGLE_CLIENT_ID, c.FACEBOOK_APP_ID, c.APPLE_SERVICES_ID].every((v) => v === undefined) ||
      c.PUBLIC_ORIGIN !== undefined,
    {
      path: ['PUBLIC_ORIGIN'],
      message: 'PUBLIC_ORIGIN is required for Google, Facebook and Apple sign-in',
    },
  )
  .refine(
    (c) =>
      new Set(
        [c.VAPID_PUBLIC_KEY, c.VAPID_PRIVATE_KEY, c.VAPID_SUBJECT].map((v) => v === undefined),
      ).size === 1,
    {
      path: ['VAPID_PUBLIC_KEY'],
      message: 'reminders need all three of VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT',
    },
  )
  .refine(
    (c) =>
      !c.LEAGUES_ENABLED ||
      [c.GOOGLE_CLIENT_ID, c.FACEBOOK_APP_ID, c.APPLE_SERVICES_ID, c.BREVO_API_KEY].some(
        (v) => v !== undefined,
      ),
    {
      path: ['LEAGUES_ENABLED'],
      message:
        'leagues need a way to sign in: configure Google, Facebook, Apple or email (.env.example)',
    },
  )

export type Config = z.infer<typeof ConfigSchema>

/** Dev/test only: production refuses to boot without SESSION_TOKEN_PEPPER. */
const DEV_SESSION_TOKEN_PEPPER = 'dev-only-session-token-pepper-not-secret'

export function sessionTokenPepper(config: Config): string {
  if (config.SESSION_TOKEN_PEPPER) return config.SESSION_TOKEN_PEPPER
  if (config.NODE_ENV === 'production')
    throw new ConfigError(['SESSION_TOKEN_PEPPER: required in production'])
  return DEV_SESSION_TOKEN_PEPPER
}

export class ConfigError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`)
    this.name = 'ConfigError'
  }
}

/** Parses env once at boot. Throws ConfigError listing every invalid key; values are never echoed. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = ConfigSchema.safeParse(env)
  const issues = result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
  // The default NODE_ENV must never enable the test clock: it needs an explicit, non-production NODE_ENV.
  const testClockAllowed = env.NODE_ENV === 'development' || env.NODE_ENV === 'test'
  const testClockRequested =
    z.stringbool().safeParse(env.ENABLE_TEST_CLOCK ?? 'false').data === true
  if (testClockRequested && !testClockAllowed) {
    issues.push('ENABLE_TEST_CLOCK: requires NODE_ENV explicitly set to development or test')
  }
  if (!result.success || issues.length > 0) throw new ConfigError(issues)
  return result.data
}

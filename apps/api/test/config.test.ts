import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../src/platform/config'

describe('loadConfig', () => {
  it('applies defaults (API dev port 5318, test clock off)', () => {
    expect(loadConfig({})).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 5318,
      LOG_LEVEL: 'info',
      TRUST_PROXY: 0,
      ENABLE_TEST_CLOCK: false,
      DISTRIBUTION_MIN_COHORT: 50,
      ALERT_SLOW_P95_MS: 500,
      ALERT_MIN_DAILY_DAYS: 14,
      DATABASE_POOL_MAX: 10,
      RATE_LIMIT_DEFAULT_PER_MINUTE: 300,
      RATE_LIMIT_GUEST_CREATE_PER_HOUR: 10,
      RATE_LIMIT_PROFILE_UPDATE_PER_HOUR: 20,
      RATE_LIMIT_NAME_REPORT_PER_DAY: 3,
      RATE_LIMIT_ROUND_START_PER_MINUTE: 30,
      RATE_LIMIT_ROUND_ACTION_PER_MINUTE: 60,
      RATE_LIMIT_IMPORT_PER_DAY: 5,
      RATE_LIMIT_SIGN_IN_PER_HOUR: 20,
      RATE_LIMIT_USAGE_PER_MINUTE: 60,
      RATE_LIMIT_PROBLEM_REPORT_PER_HOUR: 5,
      LEAGUES_ENABLED: false,
      SUBMIT_GRACE_MS: 2000,
      ROUND_SWEEP_INTERVAL_MS: 60000,
      JOB_POLL_INTERVAL_MS: 5000,
      JOB_BATCH_SIZE: 10,
      RETENTION_SESSION_GRACE_DAYS: 1,
      RETENTION_INACTIVE_GUEST_DAYS: 400,
      RETENTION_BATCH_SIZE: 1000,
    })
  })

  it('refuses an inactive-guest retention shorter than the 400-day cookie lifetime', () => {
    expect(() => loadConfig({ RETENTION_INACTIVE_GUEST_DAYS: '399' })).toThrow(
      /RETENTION_INACTIVE_GUEST_DAYS/,
    )
  })

  const APPLE = {
    PUBLIC_ORIGIN: 'https://t.example',
    APPLE_SERVICES_ID: 'example.t10.web',
    APPLE_TEAM_ID: 'TEAM123456',
    APPLE_KEY_ID: 'KEY1234567',
    APPLE_PRIVATE_KEY: generateKeyPairSync('ec', { namedCurve: 'P-256' })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  }

  it('reads an Apple key with its line breaks, or written on one line (ADR-0022 §2)', () => {
    const oneLine = { ...APPLE, APPLE_PRIVATE_KEY: APPLE.APPLE_PRIVATE_KEY.replaceAll('\n', '\\n') }
    expect(loadConfig(oneLine).APPLE_PRIVATE_KEY).toBe(APPLE.APPLE_PRIVATE_KEY)
    expect(loadConfig(APPLE).APPLE_PRIVATE_KEY).toBe(APPLE.APPLE_PRIVATE_KEY)
  })

  it('never repeats a refused Apple key in the error', () => {
    const run = () => loadConfig({ ...APPLE, APPLE_PRIVATE_KEY: 'top-secret' })
    expect(run).toThrow(/APPLE_PRIVATE_KEY/)
    expect(run).not.toThrow(/top-secret/)
  })

  it('any one way to sign in is enough for leagues', () => {
    const email = { BREVO_API_KEY: 'k', EMAIL_FROM: 'play@t.example' }
    expect(loadConfig({ ...email, LEAGUES_ENABLED: 'true' }).LEAGUES_ENABLED).toBe(true)
    expect(loadConfig({ ...APPLE, LEAGUES_ENABLED: 'true' }).LEAGUES_ENABLED).toBe(true)
    const facebook = {
      PUBLIC_ORIGIN: 'https://t.example',
      FACEBOOK_APP_ID: '1',
      FACEBOOK_APP_SECRET: 's',
    }
    expect(loadConfig({ ...facebook, LEAGUES_ENABLED: 'true' }).LEAGUES_ENABLED).toBe(true)
  })

  it.each([
    ['half the credentials', { GOOGLE_CLIENT_ID: 'id', PUBLIC_ORIGIN: 'https://t.example' }],
    ['half the Facebook settings', { FACEBOOK_APP_ID: '1', PUBLIC_ORIGIN: 'https://t.example' }],
    ['Facebook and no public origin', { FACEBOOK_APP_ID: '1', FACEBOOK_APP_SECRET: 's' }],
    ['no public origin', { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' }],
    ['leagues without sign-in', { LEAGUES_ENABLED: 'true' }],
    ['an email key and no sender', { BREVO_API_KEY: 'k' }],
    ['part of the Apple settings', { APPLE_SERVICES_ID: 'id', PUBLIC_ORIGIN: 'https://t.example' }],
    ['an Apple key that is not one', { ...APPLE, APPLE_PRIVATE_KEY: 'nope' }],
    ['Apple and no public origin', { ...APPLE, PUBLIC_ORIGIN: undefined }],
  ])('refuses sign-in configured with %s (ADR-0019)', (_name, env) => {
    expect(() => loadConfig(env)).toThrow(ConfigError)
  })

  const PROD = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://db/t10',
    SESSION_TOKEN_PEPPER: 'p'.repeat(32),
    PUBLIC_ORIGIN: 'https://top10.example',
  }

  it.each([
    [{ PORT: '4318' }, { PORT: 4318 }],
    [{ TRUST_PROXY: '2' }, { TRUST_PROXY: 2 }],
    [
      { ENABLE_TEST_CLOCK: '1', NODE_ENV: 'test' },
      { ENABLE_TEST_CLOCK: true, NODE_ENV: 'test' },
    ],
    [{ ENABLE_TEST_CLOCK: 'true', NODE_ENV: 'development' }, { ENABLE_TEST_CLOCK: true }],
    [
      { RATE_LIMIT_DEFAULT_PER_MINUTE: '5', RATE_LIMIT_GUEST_CREATE_PER_HOUR: '1' },
      { RATE_LIMIT_DEFAULT_PER_MINUTE: 5, RATE_LIMIT_GUEST_CREATE_PER_HOUR: 1 },
    ],
    [{ PUBLIC_ORIGIN: 'https://top10.example' }, { PUBLIC_ORIGIN: 'https://top10.example' }],
    [
      { DATABASE_URL: 'postgres://t10:t10@127.0.0.1:5319/t10' },
      { DATABASE_URL: 'postgres://t10:t10@127.0.0.1:5319/t10' },
    ],
    [{ DATABASE_POOL_MAX: '4' }, { DATABASE_POOL_MAX: 4 }],
    [PROD, { NODE_ENV: 'production' }],
  ])('parses %j', (env, expected) => {
    expect(loadConfig(env)).toMatchObject(expected)
  })

  it.each([
    [{ PORT: 'abc' }, 'PORT'],
    [{ PORT: '70000' }, 'PORT'],
    [{ NODE_ENV: 'staging' }, 'NODE_ENV'],
    [{ LOG_LEVEL: 'verbose' }, 'LOG_LEVEL'],
    [{ TRUST_PROXY: 'maybe' }, 'TRUST_PROXY'],
    // A boolean would trust any client-supplied X-Forwarded-For.
    [{ TRUST_PROXY: 'true' }, 'TRUST_PROXY'],
    [{ TRUST_PROXY: '-1' }, 'TRUST_PROXY'],
    [{ PUBLIC_ORIGIN: 'not a url' }, 'PUBLIC_ORIGIN'],
    [{ NODE_ENV: 'production', ENABLE_TEST_CLOCK: 'true' }, 'ENABLE_TEST_CLOCK'],
    [{ ...PROD, ENABLE_TEST_CLOCK: 'true' }, 'ENABLE_TEST_CLOCK'],
    // The default NODE_ENV (development) is not explicit enough to enable it.
    [{ ENABLE_TEST_CLOCK: 'true' }, 'ENABLE_TEST_CLOCK'],
    [{ ...PROD, SESSION_TOKEN_PEPPER: undefined }, 'SESSION_TOKEN_PEPPER'],
    [{ SESSION_TOKEN_PEPPER: 'too-short' }, 'SESSION_TOKEN_PEPPER'],
    [{ ...PROD, PUBLIC_ORIGIN: undefined }, 'PUBLIC_ORIGIN'],
    [{ RATE_LIMIT_DEFAULT_PER_MINUTE: '0' }, 'RATE_LIMIT_DEFAULT_PER_MINUTE'],
    [{ DATABASE_URL: 'mysql://db/t10' }, 'DATABASE_URL'],
    [{ DATABASE_POOL_MAX: '0' }, 'DATABASE_POOL_MAX'],
    [{ NODE_ENV: 'production' }, 'DATABASE_URL'],
  ])('rejects %j naming %s', (env, key) => {
    expect(() => loadConfig(env)).toThrow(ConfigError)
    try {
      loadConfig(env)
    } catch (err) {
      expect((err as ConfigError).issues.some((i) => i.startsWith(`${key}:`))).toBe(true)
    }
  })

  describe('DISTRIBUTION_MIN_COHORT (ADR-0017 §10)', () => {
    it('defaults to 50', () => {
      expect(loadConfig({}).DISTRIBUTION_MIN_COHORT).toBe(50)
      expect(loadConfig(PROD).DISTRIBUTION_MIN_COHORT).toBe(50)
    })

    it('can be lowered in development and on staging, never in production', () => {
      expect(loadConfig({ DISTRIBUTION_MIN_COHORT: '3' }).DISTRIBUTION_MIN_COHORT).toBe(3)
      expect(
        loadConfig({ ...PROD, DEPLOY_ENV: 'staging', DISTRIBUTION_MIN_COHORT: '3' })
          .DISTRIBUTION_MIN_COHORT,
      ).toBe(3)
      expect(() => loadConfig({ ...PROD, DISTRIBUTION_MIN_COHORT: '3' })).toThrow(ConfigError)
      expect(() =>
        loadConfig({ ...PROD, DEPLOY_ENV: 'other', DISTRIBUTION_MIN_COHORT: '3' }),
      ).toThrow(ConfigError)
    })

    it('rejects 0 and anything above 50', () => {
      expect(() => loadConfig({ DISTRIBUTION_MIN_COHORT: '0' })).toThrow(ConfigError)
      expect(() => loadConfig({ DISTRIBUTION_MIN_COHORT: '51' })).toThrow(ConfigError)
    })
  })

  describe('daily reminders (ADR-0028)', () => {
    const VAPID = {
      VAPID_PUBLIC_KEY: 'public',
      VAPID_PRIVATE_KEY: 'private',
      VAPID_SUBJECT: 'mailto:ops@example.com',
    }
    it('takes all three keys', () => {
      expect(loadConfig(VAPID)).toMatchObject(VAPID)
      expect(loadConfig({ ...VAPID, VAPID_SUBJECT: 'https://example.com' }).VAPID_SUBJECT).toBe(
        'https://example.com',
      )
    })
    it('refuses some but not all of them', () => {
      expect(() => loadConfig({ VAPID_PUBLIC_KEY: 'public' })).toThrow(/VAPID/)
      expect(() => loadConfig({ ...VAPID, VAPID_SUBJECT: undefined })).toThrow(/VAPID/)
    })
    it('refuses a subject push services cannot reach', () => {
      expect(() => loadConfig({ ...VAPID, VAPID_SUBJECT: 'ops@example.com' })).toThrow(ConfigError)
    })
  })

  it('reports every invalid key at once', () => {
    try {
      loadConfig({ PORT: 'abc', LOG_LEVEL: 'loud' })
      expect.unreachable()
    } catch (err) {
      expect((err as ConfigError).issues).toHaveLength(2)
    }
  })
})

import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../src/platform/config'

describe('loadConfig', () => {
  it('applies defaults (API dev port 5318, test clock off)', () => {
    expect(loadConfig({})).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 5318,
      LOG_LEVEL: 'info',
      TRUST_PROXY: false,
      ENABLE_TEST_CLOCK: false,
      DATABASE_POOL_MAX: 10,
    })
  })

  it.each([
    [{ PORT: '4318' }, { PORT: 4318 }],
    [{ TRUST_PROXY: 'true' }, { TRUST_PROXY: true }],
    [{ ENABLE_TEST_CLOCK: '1', NODE_ENV: 'test' }, { ENABLE_TEST_CLOCK: true, NODE_ENV: 'test' }],
    [{ PUBLIC_ORIGIN: 'https://top10.example' }, { PUBLIC_ORIGIN: 'https://top10.example' }],
    [{ DATABASE_URL: 'postgres://t10:t10@127.0.0.1:5319/t10' }, { DATABASE_URL: 'postgres://t10:t10@127.0.0.1:5319/t10' }],
    [{ DATABASE_POOL_MAX: '4' }, { DATABASE_POOL_MAX: 4 }],
    [{ NODE_ENV: 'production', DATABASE_URL: 'postgresql://db/t10' }, { NODE_ENV: 'production' }],
  ])('parses %j', (env, expected) => {
    expect(loadConfig(env)).toMatchObject(expected)
  })

  it.each([
    [{ PORT: 'abc' }, 'PORT'],
    [{ PORT: '70000' }, 'PORT'],
    [{ NODE_ENV: 'staging' }, 'NODE_ENV'],
    [{ LOG_LEVEL: 'verbose' }, 'LOG_LEVEL'],
    [{ TRUST_PROXY: 'maybe' }, 'TRUST_PROXY'],
    [{ PUBLIC_ORIGIN: 'not a url' }, 'PUBLIC_ORIGIN'],
    [{ NODE_ENV: 'production', ENABLE_TEST_CLOCK: 'true' }, 'ENABLE_TEST_CLOCK'],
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

  it('reports every invalid key at once', () => {
    try {
      loadConfig({ PORT: 'abc', LOG_LEVEL: 'loud' })
      expect.unreachable()
    } catch (err) {
      expect((err as ConfigError).issues).toHaveLength(2)
    }
  })
})

import { describe, expect, it } from 'vitest'
import { contentDatabaseUrl } from '../scripts/contentDatabaseUrl'

const OWNER = 'postgres://owner@db/t10'
const CONTENT = 'postgres://t10_content@db/t10'

describe('contentDatabaseUrl', () => {
  it.each([
    [{ CONTENT_DATABASE_URL: CONTENT, DATABASE_URL: OWNER, NODE_ENV: 'production' }, CONTENT],
    [{ CONTENT_DATABASE_URL: CONTENT }, CONTENT],
    [{ DATABASE_URL: OWNER, NODE_ENV: 'development' }, OWNER],
  ])('%j → %s', (env, expected) => {
    expect(contentDatabaseUrl(env)).toBe(expected)
  })

  it.each([
    [{ DATABASE_URL: OWNER }],
    [{ DATABASE_URL: OWNER, NODE_ENV: 'production' }],
    [{ DATABASE_URL: OWNER, NODE_ENV: 'test' }],
    [{ NODE_ENV: 'development' }],
  ])('refuses the owner URL fallback for %j', (env) => {
    expect(() => contentDatabaseUrl(env)).toThrow(/CONTENT_DATABASE_URL/)
  })
})

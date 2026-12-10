import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { ReadyResponse } from '@t10/contracts'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { expectedMigrationCount } from '../../src/platform/db'
import { runMigrations } from '../../src/platform/migrate'

const databaseUrl = inject('databaseUrl')

describe.skipIf(databaseUrl === null)('readiness against Testcontainers Postgres', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp({
      config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: databaseUrl ?? undefined }),
      logger: false,
    })
  })
  afterAll(async () => {
    await app.close()
  })

  it('GET /readyz → 200 with the database ok and migrations at the expected version', async () => {
    const res = await app.inject({ method: 'GET', url: '/readyz' })
    expect(res.statusCode).toBe(200)
    const expected = expectedMigrationCount()
    expect(ReadyResponse.parse(res.json())).toEqual({
      status: 'ready',
      checks: { database: { status: 'ok', migrations: { applied: expected, expected } } },
    })
  })

  it('GET /readyz → 503 not_ready when the database is reachable but not migrated', async () => {
    const admin = new pg.Client({ connectionString: databaseUrl ?? undefined })
    await admin.connect()
    const name = `unmigrated_${randomUUID().replaceAll('-', '')}`
    await admin.query(`create database ${name}`)
    const url = new URL(databaseUrl ?? '')
    url.pathname = `/${name}`
    const fresh = await buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: url.toString() }), logger: false })
    try {
      const res = await fresh.inject({ method: 'GET', url: '/readyz' })
      expect(res.statusCode).toBe(503)
      expect(ReadyResponse.parse(res.json())).toEqual({
        status: 'not_ready',
        checks: { database: { status: 'ok', migrations: { applied: 0, expected: expectedMigrationCount() } } },
      })
    } finally {
      await fresh.close()
      await admin.query(`drop database ${name}`)
      await admin.end()
    }
  })

  describe('as the least-privilege role t10_app', () => {
    let admin: pg.Client
    let dbName: string
    let role: string
    let appUrl: string
    let ownerUrl: string
    let leastPrivilege: FastifyInstance

    beforeAll(async () => {
      const suffix = randomUUID().replaceAll('-', '')
      dbName = `readyz_${suffix}`
      role = `t10_app_it_${suffix.slice(0, 12)}`
      admin = new pg.Client({ connectionString: databaseUrl ?? undefined })
      await admin.connect()
      await admin.query(`create database ${dbName}`)
      const url = new URL(databaseUrl ?? '')
      url.pathname = `/${dbName}`
      ownerUrl = url.toString()
      await runMigrations(ownerUrl)
      await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
      url.username = role
      url.password = 'it-only'
      appUrl = url.toString()
      leastPrivilege = await buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: appUrl }), logger: false })
    })
    afterAll(async () => {
      await leastPrivilege.close()
      await admin.query(`drop database ${dbName} with (force)`)
      await admin.query(`drop role ${role}`)
      await admin.end()
    })

    it('GET /readyz → 200 (t10_app can read the migration journal)', async () => {
      const res = await leastPrivilege.inject({ method: 'GET', url: '/readyz' })
      expect(res.statusCode).toBe(200)
      const expected = expectedMigrationCount()
      expect(ReadyResponse.parse(res.json())).toEqual({
        status: 'ready',
        checks: { database: { status: 'ok', migrations: { applied: expected, expected } } },
      })
    })

    it('GET /readyz → 503 permission_denied (not down) when the grant is missing', async () => {
      const owner = new pg.Client({ connectionString: ownerUrl })
      await owner.connect()
      try {
        await owner.query(`revoke select on drizzle.__drizzle_migrations from t10_app`)
        const res = await leastPrivilege.inject({ method: 'GET', url: '/readyz' })
        expect(res.statusCode).toBe(503)
        expect(ReadyResponse.parse(res.json())).toEqual({
          status: 'not_ready',
          checks: { database: { status: 'permission_denied' } },
        })
      } finally {
        await owner.query(`grant select on drizzle.__drizzle_migrations to t10_app`)
        await owner.end()
      }
    })
  })
})

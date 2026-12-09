import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { ReadyResponse } from '@t10/contracts'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { expectedMigrationCount } from '../../src/platform/db'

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
})

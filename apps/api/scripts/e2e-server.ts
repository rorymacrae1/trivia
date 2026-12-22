/**
 * The API for `npm run e2e:api` (plan M5f): a fresh `t10_e2e` database on the local Postgres (`npm run db:up`),
 * migrated, loaded with the committed seed, then the server on 4318 with the test clock.
 *
 * TEST DATA ONLY: every seed question is still a draft and the schedule is a prototype, which the importer never
 * publishes (ADR-0011, ADR-0014 §8). Here they are promoted to verified so Daily and Unlimited have content.
 */
import pg from 'pg'
import { buildApp } from '../src/app'
import { importContent } from '../src/modules/content/import'
import { loadConfig } from '../src/platform/config'
import { createDatabase } from '../src/platform/db'
import { runMigrations } from '../src/platform/migrate'
import { loadCommittedContent } from './loadContent'
import { promoteDrafts } from './promoteDrafts'

const ADMIN_URL = process.env.E2E_ADMIN_DATABASE_URL ?? 'postgres://t10:t10@127.0.0.1:5319/postgres'
const DB = 't10_e2e'
/** First day of the committed schedule: every scheduled day is imported. */
const FIRST_DAY = '2026-12-08'

const admin = new pg.Client({ connectionString: ADMIN_URL })
await admin.connect()
await admin.query(`drop database if exists ${DB} with (force)`)
await admin.query(`create database ${DB}`)
await admin.end()

const url = new URL(ADMIN_URL)
url.pathname = `/${DB}`
const databaseUrl = url.toString()
await runMigrations(databaseUrl)

const owner = new pg.Client({ connectionString: databaseUrl })
await owner.connect()
await owner.query('select t10_create_round_action_partitions($1, 12)', [
  new Date(`${FIRST_DAY}T00:00:00Z`),
])
await owner.end()

const content = loadCommittedContent()
const { pool, db } = createDatabase({ url: databaseUrl, poolMax: 1 })
await importContent(db, {
  ...promoteDrafts(content, FIRST_DAY, 'e2e', FIRST_DAY),
  today: FIRST_DAY,
  gitSha: null,
})
await pool.end()

/**
 * Google's token endpoint, faked: the test plays Google in the browser and packs who signed in, and the nonce it was
 * sent, into the authorisation code. Everything else on the way is the real code.
 */
const CLIENT_ID = 'e2e-client'
const fakeGoogle: typeof fetch = async (_url, init) => {
  const code = new URLSearchParams(String(init?.body)).get('code') ?? ''
  const { sub, nonce } = JSON.parse(Buffer.from(code, 'base64url').toString()) as {
    sub: string
    nonce: string
  }
  const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, nonce, exp: 4e9 }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return new Response(JSON.stringify({ id_token: `e30.${payload}.e2e` }), { status: 200 })
}

const config = loadConfig({
  ...process.env,
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '4318',
  DATABASE_URL: databaseUrl,
  ENABLE_TEST_CLOCK: 'true',
  LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
  // One guest per browser context, many contexts per run, one IP.
  RATE_LIMIT_DEFAULT_PER_MINUTE: '100000',
  RATE_LIMIT_GUEST_CREATE_PER_HOUR: '100000',
  RATE_LIMIT_PROFILE_UPDATE_PER_HOUR: '100000',
  RATE_LIMIT_ROUND_START_PER_MINUTE: '100000',
  RATE_LIMIT_ROUND_ACTION_PER_MINUTE: '100000',
  RATE_LIMIT_IMPORT_PER_DAY: '100000',
  RATE_LIMIT_SIGN_IN_PER_HOUR: '100000',
  PUBLIC_ORIGIN: 'http://localhost:4317',
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: 'e2e-secret',
  LEAGUES_ENABLED: 'true',
  // The frozen test clock drives expiry; background loops would race the tests.
  ROUND_SWEEP_INTERVAL_MS: '0',
  JOB_POLL_INTERVAL_MS: '0',
})
const app = await buildApp({ config, signInFetch: fakeGoogle })
// The job loop is off, so tests run the due jobs (league places, settling) when they need them.
app.post('/__test/jobs', { config: { csrf: false } }, async () => {
  await app.jobs.schedulePeriodic()
  while ((await app.jobs.runDue()).claimed > 0);
  return { ok: true }
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)))
}
await app.listen({ host: config.HOST, port: config.PORT })
console.log(`e2e API on http://127.0.0.1:${config.PORT} (database ${DB})`)

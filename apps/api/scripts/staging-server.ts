/**
 * Local staging for `npm run staging` (plan M5f): the API on 5318 with the real clock, against a `t10_staging`
 * database on the local Postgres (5319), kept between runs so guests, rounds and streaks persist. Pair it with
 * `npm run dev:staging` (the SPA in API mode on 5317). `-- --reset` drops the database first.
 *
 * NOT FOR PRODUCTION: the seed's draft questions and prototype schedule are promoted to verified
 * (`promoteDrafts.ts`). Refuses any database host other than this machine.
 */
import pg from 'pg'
import { buildApp } from '../src/app'
import { importContent } from '../src/modules/content/import'
import { loadConfig } from '../src/platform/config'
import { createDatabase } from '../src/platform/db'
import { runMigrations } from '../src/platform/migrate'
import { loadCommittedContent } from './loadContent'
import { promoteDrafts } from './promoteDrafts'

const ADMIN_URL =
  process.env.STAGING_ADMIN_DATABASE_URL ?? 'postgres://t10:t10@127.0.0.1:5319/postgres'
const DB = 't10_staging'
const reset = process.argv.includes('--reset')

const url = new URL(ADMIN_URL)
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
  console.error(`staging: refusing ${url.hostname}; promoted drafts stay on this machine`)
  process.exit(1)
}

const admin = new pg.Client({ connectionString: ADMIN_URL })
try {
  await admin.connect()
} catch (error) {
  console.error(`staging: no Postgres at ${url.host}. Start it first (npm run db:up).`)
  throw error
}
if (reset) await admin.query(`drop database if exists ${DB} with (force)`)
const exists = await admin.query('select 1 from pg_database where datname = $1', [DB])
if (exists.rowCount === 0) await admin.query(`create database ${DB}`)
await admin.end()

url.pathname = `/${DB}`
const databaseUrl = url.toString()
await runMigrations(databaseUrl)

const now = new Date()
const today = now.toISOString().slice(0, 10)
const owner = new pg.Client({ connectionString: databaseUrl })
await owner.connect()
await owner.query('select t10_create_round_action_partitions($1, 12)', [now])
await owner.end()

// Idempotent: unchanged questions are skipped, schedule days before today are left alone.
const { pool, db } = createDatabase({ url: databaseUrl, poolMax: 1 })
await importContent(db, {
  // A fixed date, so a re-run finds the questions unchanged instead of re-stamping them daily.
  ...promoteDrafts(loadCommittedContent(), '2026-12-08', 'staging', today),
  today,
  gitSha: null,
  // Like the hosted staging deploy: future prototype days follow a regenerated schedule (ADR-0007 §4b).
  replaceFutureDays: true,
  // Labels follow the file too (ADR-0018 §7).
  relabel: true,
})
await pool.end()

const config = loadConfig({
  ...process.env,
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: '5318',
  DATABASE_URL: databaseUrl,
  ENABLE_TEST_CLOCK: 'false',
  LOG_LEVEL: process.env.LOG_LEVEL ?? 'info',
})
const app = await buildApp({ config })
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)))
}
await app.listen({ host: config.HOST, port: config.PORT })
console.log(
  `staging API on http://127.0.0.1:${config.PORT} (database ${DB}). Run npm run dev:staging and open http://localhost:5317`,
)

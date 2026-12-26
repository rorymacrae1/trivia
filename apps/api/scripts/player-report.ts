import { readFileSync } from 'node:fs'
import { ConfigError, loadConfig } from '../src/platform/config'
import { createDatabase } from '../src/platform/db'
import { formatPlayerReport, type PlayerReport } from './formatPlayerReport'

// Weekly player report: who came back, first rounds and the Daily. Read-only.
// Usage: npm run report:players [-- --json]   Runs as DATABASE_URL (t10_app).
let config
try {
  config = loadConfig(process.env)
} catch (err) {
  console.error(err instanceof ConfigError ? err.message : err)
  process.exit(1)
}
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL is required. See apps/api/.env.example.')
  process.exit(1)
}

const { pool } = createDatabase({ url: config.DATABASE_URL, poolMax: 1 })
let exitCode = 0
try {
  const sql = readFileSync(new URL('./player-report.sql', import.meta.url), 'utf8')
  const report = (await pool.query<{ report: PlayerReport }>(sql)).rows[0]?.report
  if (!report) throw new Error('The report query returned no row.')
  console.log(
    process.argv.includes('--json') ? JSON.stringify(report, null, 2) : formatPlayerReport(report),
  )
} catch (err) {
  exitCode = 1
  console.error(err)
} finally {
  await pool.end()
}
process.exit(exitCode)

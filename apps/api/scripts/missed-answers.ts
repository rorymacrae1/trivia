import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { ConfigError, loadConfig } from '../src/platform/config'
import { createDatabase } from '../src/platform/db'
import { loadCommittedContent } from './loadContent'
import { formatMissedAnswers, missedAnswers, type MissedRow } from './missedAnswers'

// The weekly "nearly right" list (ADR-0033): wrong answers that may be a missing wording. Read-only.
// Usage: npm run report:missed [-- --json] [-- --rows <file>]   Runs as DATABASE_URL (t10_app).
// --rows reads what missed-answers.sql returned, as a JSON array, for a machine that can't reach the database.
const rowsSchema = z.array(
  z.object({ questionId: z.string(), typed: z.string(), players: z.number().int().positive() }),
)

async function fromDatabase(): Promise<MissedRow[]> {
  const config = loadConfig(process.env)
  if (!config.DATABASE_URL)
    throw new ConfigError(['DATABASE_URL is required. See apps/api/.env.example.'])
  const { pool } = createDatabase({ url: config.DATABASE_URL, poolMax: 1 })
  try {
    const sql = readFileSync(new URL('./missed-answers.sql', import.meta.url), 'utf8')
    return (await pool.query<MissedRow>(sql)).rows
  } finally {
    await pool.end()
  }
}

try {
  const args = process.argv.slice(2)
  const file = args.includes('--rows') ? args[args.indexOf('--rows') + 1] : null
  if (file === undefined) throw new Error('--rows needs a file.')
  const rows = file
    ? rowsSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
    : await fromDatabase()
  const result = missedAnswers(rows, loadCommittedContent().questions)
  console.log(
    args.includes('--json') ? JSON.stringify(result, null, 2) : formatMissedAnswers(result),
  )
} catch (err) {
  console.error(err instanceof ConfigError ? err.message : err)
  process.exitCode = 1
}

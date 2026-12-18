import { createDatabase } from '../src/platform/db'
import { ConfigError, loadConfig } from '../src/platform/config'
import {
  deleteExpiredSessions,
  deleteInactiveGuests,
  type RetentionPolicy,
} from '../src/modules/identity'

// ADR-0009 §7 retention, run by hand or by a scheduler until the M5e job runner calls the same functions.
// Usage: npm run retention [-- --sessions | --guests]   (default: both). Runs as DATABASE_URL (t10_app).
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
const only = process.argv.includes('--sessions')
  ? 'sessions'
  : process.argv.includes('--guests')
    ? 'guests'
    : 'both'
const policy: RetentionPolicy = {
  sessionGraceDays: config.RETENTION_SESSION_GRACE_DAYS,
  inactiveGuestDays: config.RETENTION_INACTIVE_GUEST_DAYS,
  batchSize: config.RETENTION_BATCH_SIZE,
}

const { pool, db } = createDatabase({ url: config.DATABASE_URL, poolMax: 1 })
let code = 0
try {
  const now = Date.now()
  const summary: Record<string, number> = {}
  if (only !== 'guests')
    summary.expiredSessionsDeleted = (await deleteExpiredSessions(db, now, policy)).deleted
  if (only !== 'sessions')
    summary.inactiveGuestsDeleted = (await deleteInactiveGuests(db, now, policy)).deleted
  console.log(JSON.stringify({ policy, ...summary }))
} catch (err) {
  code = 1
  console.error(err)
} finally {
  await pool.end()
}
process.exit(code)

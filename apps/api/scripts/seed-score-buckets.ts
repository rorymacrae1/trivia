/**
 * STAGING ONLY (ADR-0017 §10). Writes a synthetic bell curve of Daily scores into `daily_score_bucket`, so a few
 * testers can see the score curve and percentile without the real 50-player minimum being lowered.
 *
 *   DEPLOY_ENV=staging DATABASE_URL=… npm run staging:seed-buckets -- [--date YYYY-MM-DD] [--players N] [--clear]
 *
 * Refuses unless `DEPLOY_ENV=staging` and the database name ends `_staging`. Idempotent: it sets the counts, it does
 * not add to them, so running it twice changes nothing. Real finishers add to the seeded counts. The reconcile job
 * re-derives a day's counts from real rounds once the day is final (two days on), which removes these: re-run it.
 * Writes nothing for a player: no accounts, no rounds, only anonymous counts.
 */
import pg from 'pg'
import { dailyKeyFromInstant } from '@t10/domain'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? undefined : args[i + 1]
}

if (process.env.DEPLOY_ENV !== 'staging') {
  console.error(
    'seed-score-buckets: refusing without DEPLOY_ENV=staging (staging only, ADR-0017 §10)',
  )
  process.exit(1)
}
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('seed-score-buckets: DATABASE_URL is not set')
  process.exit(1)
}
const dbName = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ''))
if (!dbName.endsWith('_staging')) {
  console.error(`seed-score-buckets: refusing database "${dbName}": the name must end _staging`)
  process.exit(1)
}

const date = flag('date') ?? dailyKeyFromInstant(Date.now())
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error('seed-score-buckets: --date must be YYYY-MM-DD')
  process.exit(1)
}
const players = Number(flag('players') ?? 120)
if (!Number.isInteger(players) || players < 100 || players > 5000) {
  console.error(
    'seed-score-buckets: --players must be a whole number from 100 to 5000 (fewer would leave the combined curve under 50)',
  )
  process.exit(1)
}

/** A bell curve of `n` players over scores 0..max, centred a little above the middle. Deterministic. */
function bell(max: number, n: number): number[] {
  const mean = max * 0.55
  const sd = max * 0.18
  const weights = Array.from({ length: max + 1 }, (_, s) =>
    Math.exp(-((s - mean) ** 2) / (2 * sd ** 2)),
  )
  const total = weights.reduce((a, b) => a + b, 0)
  return weights.map((w) => Math.round((w / total) * n))
}

const rows: Array<{ difficulty: string; max: number; n: number }> = [
  { difficulty: 'easy', max: 60, n: players },
  { difficulty: 'medium', max: 60, n: Math.round(players * 0.9) },
  { difficulty: 'hard', max: 60, n: Math.round(players * 0.8) },
  // Fewer players finish all three.
  { difficulty: 'combined', max: 180, n: Math.round(players * 0.7) },
]

const client = new pg.Client({ connectionString: databaseUrl })
await client.connect()
try {
  await client.query('begin')
  await client.query('delete from daily_score_bucket where daily_date = $1', [date])
  if (!args.includes('--clear')) {
    for (const { difficulty, max, n } of rows) {
      const counts = bell(max, n)
      for (let score = 0; score <= max; score += 1) {
        const count = counts[score] ?? 0
        if (count === 0) continue
        await client.query(
          `insert into daily_score_bucket (daily_date, difficulty, score, players) values ($1, $2, $3, $4)`,
          [date, difficulty, score, count],
        )
      }
    }
  }
  await client.query('commit')
  console.log(
    args.includes('--clear')
      ? `seed-score-buckets: cleared the counts for ${date}`
      : `seed-score-buckets: seeded ${date} with about ${players} synthetic finishers per difficulty (database ${dbName})`,
  )
} catch (error) {
  await client.query('rollback')
  throw error
} finally {
  await client.end()
}

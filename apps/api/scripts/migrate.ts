import pg from 'pg'
import { runMigrations } from '../src/platform/migrate'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is required (owner role). See apps/api/.env.example.')
  process.exit(1)
}
await runMigrations(url)
console.log('Migrations applied.')

// Deploy step (ADR-0011): keep round_action partitions 8 weeks ahead of now.
const client = new pg.Client({ connectionString: url })
await client.connect()
try {
  const { rows } = await client.query<{ created: number }>(
    `select t10_create_round_action_partitions(now(), 9) as created`,
  )
  console.log(`round_action partitions created: ${rows[0]?.created ?? 0}.`)
} finally {
  await client.end()
}

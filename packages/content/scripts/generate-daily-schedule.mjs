// Appends days to packages/content/src/daily-schedule.json. Never edits existing entries (ADR-0007 §4).
// Usage: npm run schedule:daily [-- --days 30 --allow-draft]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const file = value(
  '--file',
  fileURLToPath(new URL('../src/daily-schedule.json', import.meta.url)),
)
const days = Number(value('--days', '30'))
const allowDraft = flag('--allow-draft')
if (!Number.isInteger(days) || days < 1) {
  console.error('--days must be a positive integer')
  process.exit(1)
}

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  logLevel: 'error',
})
try {
  const { seedQuestions, seedErrors } = await server.ssrLoadModule('/src/seedQuestions.ts')
  const { emptySchedule, extendSchedule } = await server.ssrLoadModule(
    '@t10/domain/daily/schedule',
  )
  const { dailyKeyFromInstant } = await server.ssrLoadModule('@t10/domain/dateKey')
  if (seedErrors.length > 0) throw new Error(JSON.stringify(seedErrors, null, 2))

  const now = Date.now()
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : emptySchedule()
  const after = extendSchedule(before, seedQuestions, {
    today: dailyKeyFromInstant(now),
    days,
    generatedAt: new Date(now).toISOString(),
    allowDraft,
  })
  const added = Object.keys(after.entries).length - Object.keys(before.entries).length
  writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`)
  console.log(`Added ${added} day(s); ${Object.keys(after.entries).length} total.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await server.close()
}

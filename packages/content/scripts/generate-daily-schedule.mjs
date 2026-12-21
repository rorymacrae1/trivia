// Appends days to packages/content/src/daily-schedule.json. Never edits existing entries (ADR-0007 §4).
// Usage: npm run schedule:daily [-- --days 30 --allow-draft]
//        npm run schedule:daily -- --regenerate-from YYYY-MM-DD   (prototype days after today only, ADR-0007 §4b)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const file = value('--file', fileURLToPath(new URL('../src/daily-schedule.json', import.meta.url)))
const days = Number(value('--days', '30'))
const allowDraft = flag('--allow-draft')
const regenerate = value('--regenerate-from', null)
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
  const { emptySchedule, extendSchedule, regenerateFrom } = await server.ssrLoadModule(
    '@t10/domain/daily/schedule',
  )
  const { dailyKeyFromInstant } = await server.ssrLoadModule('@t10/domain/dateKey')
  if (seedErrors.length > 0) throw new Error(JSON.stringify(seedErrors, null, 2))

  const now = Date.now()
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : emptySchedule()
  const common = {
    today: dailyKeyFromInstant(now),
    generatedAt: new Date(now).toISOString(),
    allowDraft,
    warn: (message) => console.warn(`warning: ${message}`),
  }
  const after = regenerate
    ? regenerateFrom(before, seedQuestions, regenerate, common)
    : extendSchedule(before, seedQuestions, { ...common, days })
  writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`)
  const total = Object.keys(after.entries).length
  if (regenerate) {
    const n = Object.keys(after.entries).filter((k) => k >= regenerate).length
    console.log(`Regenerated ${n} prototype day(s) from ${regenerate}; ${total} total.`)
  } else {
    console.log(`Added ${total - Object.keys(before.entries).length} day(s); ${total} total.`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await server.close()
}

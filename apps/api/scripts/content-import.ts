import { execFileSync } from 'node:child_process'
import { dailyKeyFromInstant } from '@t10/domain'
import { createDatabase } from '../src/platform/db'
import { ContentImportError, importContent } from '../src/modules/content/import'
import { loadCommittedContent } from './loadContent'
import { contentDatabaseUrl } from './contentDatabaseUrl'

let url: string
try {
  url = contentDatabaseUrl(process.env)
} catch (err) {
  console.error((err as Error).message)
  process.exit(1)
}
const dryRun = process.argv.includes('--dry-run')

function gitSha(): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

const { pool, db } = createDatabase({ url, poolMax: 1 })
let code = 0
try {
  const summary = await importContent(db, {
    ...loadCommittedContent(),
    today: dailyKeyFromInstant(Date.now()),
    gitSha: process.env.GIT_SHA ?? gitSha(),
    dryRun,
  })
  console.log(
    `${dryRun ? 'Dry run (rolled back)' : summary.changed ? 'Import applied' : 'No changes (already up to date)'}`,
  )
  console.log(JSON.stringify(summary, null, 2))
} catch (err) {
  code = 1
  console.error(err instanceof ContentImportError ? err.message : err)
} finally {
  await pool.end()
}
process.exit(code)

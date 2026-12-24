import { execFileSync } from 'node:child_process'
import { dailyKeyFromInstant } from '@t10/domain'
import { createDatabase } from '../src/platform/db'
import { ContentImportError, importContent } from '../src/modules/content/import'
import { loadCommittedContent } from './loadContent'
import { contentDatabaseUrl } from './contentDatabaseUrl'
import { promoteDrafts } from './promoteDrafts'

let url: string
try {
  url = contentDatabaseUrl(process.env)
} catch (err) {
  console.error((err as Error).message)
  process.exit(1)
}
const dryRun = process.argv.includes('--dry-run')
// Staging only (ADR-0016): publish the draft seed so API mode has content. Needs DEPLOY_ENV=staging AND a
// database whose name ends in _staging, so one misconfigured variable cannot put drafts in production.
const promote = process.argv.includes('--promote-drafts')
if (promote && process.env.DEPLOY_ENV !== 'staging') {
  console.error('--promote-drafts needs DEPLOY_ENV=staging.')
  process.exit(1)
}
// Staging only (ADR-0007 §4b): future prototype days in the database follow the file when it was regenerated.
// Behind the same guards as --promote-drafts, which it requires.
const replaceFutureDays = process.argv.includes('--replace-future-days')
if (replaceFutureDays && !promote) {
  console.error('--replace-future-days needs --promote-drafts (staging only).')
  process.exit(1)
}
// Staging only (ADR-0018 §7): published questions follow the file's category and difficulty labels.
const relabel = process.argv.includes('--relabel')
if (relabel && !promote) {
  console.error('--relabel needs --promote-drafts (staging only).')
  process.exit(1)
}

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
  if (promote) {
    const { rows } = await pool.query<{ name: string }>('select current_database() as name')
    const name = rows[0]?.name ?? ''
    if (!name.endsWith('_staging'))
      throw new Error(`--promote-drafts refused: database "${name}" is not *_staging`)
    console.log(`Promoting drafts to verified in ${name} (staging only).`)
  }
  const content = loadCommittedContent()
  const today = dailyKeyFromInstant(Date.now())
  const summary = await importContent(db, {
    // A fixed date, so re-runs find the promoted questions unchanged.
    ...(promote ? promoteDrafts(content, '2026-12-08', 'staging', today) : content),
    today,
    gitSha: process.env.GIT_SHA ?? gitSha(),
    dryRun,
    replaceFutureDays,
    relabel,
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

/**
 * CI guard (ADR-0014 §7): editorial-log.jsonl is append-only. Compares the working copy with the copy at a git
 * base ref and fails if any existing line was edited or deleted. `--base <ref>` (default origin/main, else HEAD~1).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { LOG_PATH } from '../pipeline/files'
import { isAppendOnly } from '../pipeline/log'

const git = (...a: string[]) =>
  execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const flag = process.argv.indexOf('--base')
let base = flag >= 0 ? process.argv[flag + 1] : undefined
if (!base) {
  const head = git('rev-parse', 'HEAD')
  let main = ''
  try {
    main = git('rev-parse', 'origin/main')
  } catch {
    main = ''
  }
  base = main && main !== head ? 'origin/main' : 'HEAD~1'
}
const repoPath =
  git('ls-files', '--full-name', '--', LOG_PATH) || 'packages/content/editorial-log.jsonl'
let previous = ''
try {
  previous = git('show', `${base}:${repoPath}`)
} catch {
  console.log(`editorial-log.jsonl is new at ${base}: nothing to compare.`)
  process.exit(0)
}
const current = existsSync(LOG_PATH) ? readFileSync(LOG_PATH, 'utf8') : ''
const { ok, problem } = isAppendOnly(previous, current)
if (!ok) {
  console.error(`editorial-log.jsonl must be append-only, but ${problem} (compared with ${base}).`)
  process.exit(1)
}
console.log(`editorial-log.jsonl is append-only (compared with ${base}).`)

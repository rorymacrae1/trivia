/**
 * CI guard: compares questions.seed.json with the copy at a git base ref and fails on a change the database import
 * would refuse, such as a reworded prompt without a contentVersion bump. The import in CI starts from an empty
 * database, so it can't notice. `--base <ref>` (default origin/main).
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { versionProblems, type VersionedQuestion } from '../pipeline/versions'

const flag = process.argv.indexOf('--base')
const base = (flag >= 0 ? process.argv[flag + 1] : undefined) ?? 'origin/main'
const seed = fileURLToPath(new URL('../src/questions.seed.json', import.meta.url))
const previous = execFileSync('git', ['show', `${base}:packages/content/src/questions.seed.json`], {
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
})
const problems = versionProblems(
  JSON.parse(previous) as VersionedQuestion[],
  JSON.parse(readFileSync(seed, 'utf8')) as VersionedQuestion[],
)
if (problems.length > 0) {
  console.error(
    `The content import would refuse (compared with ${base}):\n- ${problems.join('\n- ')}`,
  )
  process.exit(1)
}
console.log(`Every changed question has a new contentVersion (compared with ${base}).`)

// Plan M5f / ADR-0010 §8: the API-mode SPA must not ship questions or answers. Builds apps/web with
// VITE_DATA_SOURCE=api into a temporary folder and fails if any prompt or answer text, or a seed chunk, is in it.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const out = mkdtempSync(join(tmpdir(), 't10-api-bundle-'))

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

try {
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: join(root, 'apps/web'),
    env: { ...process.env, VITE_DATA_SOURCE: 'api' },
    stdio: 'inherit',
  })

  const seed = JSON.parse(
    readFileSync(join(root, 'packages/content/src/questions.seed.json'), 'utf8'),
  )
  // Prompts, and answers long enough not to be ordinary words in code (short ones are covered by their prompts).
  const needles = new Set()
  for (const q of seed) {
    needles.add(q.prompt)
    for (const a of [...q.answers, ...(q.extraAnswers ?? [])]) {
      if (a.canonical.length >= 9) needles.add(a.canonical)
    }
  }

  // The terms credit Wikipedia, which is also an answer. One name in one page, so nothing else gets past.
  const allowed = (rel, text) => /^assets\/Terms-/.test(rel) && text === 'Wikipedia'

  // A medal's name holds a word that is also an answer. Only the whole name is excused, never the word alone.
  const medalNames = /Geography guru/g

  // The operator's address in the legal pages holds a city that is also an answer. Only the whole address is excused.
  const operatorAddress = /33 Gillespie Road, Edinburgh/g

  const problems = []
  for (const file of files(out)) {
    const rel = file.slice(out.length + 1)
    if (/seed|dailySchedule/i.test(rel)) problems.push(`${rel}: a local data chunk`)
    if (!/\.(js|html|json|map|txt)$/.test(file)) continue
    const text = readFileSync(file, 'utf8').replace(medalNames, '').replace(operatorAddress, '')
    for (const n of needles) {
      if (text.includes(n) && !allowed(rel, n))
        problems.push(`${rel}: contains ${JSON.stringify(n)}`)
    }
  }

  if (problems.length > 0) {
    console.error(
      `API bundle leaks content (${problems.length}):\n${problems.slice(0, 20).join('\n')}`,
    )
    process.exitCode = 1
  } else {
    console.log(`API bundle is clean: ${needles.size} prompts and answers checked.`)
  }
} finally {
  rmSync(out, { recursive: true, force: true })
}

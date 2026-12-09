// Prints a per-question quality score (/10) from docs/adr/0001 addendum. Usage: npm run report:questions [-- --md]
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const md = process.argv.includes('--md')
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  logLevel: 'error',
})
try {
  const { seedQuestions, seedErrors } = await server.ssrLoadModule('/src/seedQuestions.ts')
  const { scoreQuestion, scoreOf } = await server.ssrLoadModule('@t10/domain/quality')
  if (seedErrors.length > 0) throw new Error(JSON.stringify(seedErrors, null, 2))

  const rows = seedQuestions.map((q) => {
    const items = scoreQuestion(q)
    const failing = items.filter((i) => !i.pass).map((i) => i.n)
    return {
      id: q.id,
      type: q.contentType,
      status: q.verification.approvalStatus,
      auto: items.filter((i) => i.kind === 'auto' && i.pass).length,
      human: items.filter((i) => i.kind === 'human' && i.pass).length,
      score: scoreOf(items),
      failing: failing.join(','),
    }
  })

  if (md) {
    console.log('| Question | Type | Status | Auto /6 | Human /4 | Score | Open items |')
    console.log('|---|---|---|---|---|---|---|')
    for (const r of rows) {
      console.log(
        `| \`${r.id}\` | ${r.type} | ${r.status} | ${r.auto} | ${r.human} | ${r.score}/10 | ${r.failing || '-'} |`,
      )
    }
  } else {
    console.table(rows)
  }
  const avg = rows.reduce((s, r) => s + r.score, 0) / rows.length
  console.log(`Average ${avg.toFixed(1)}/10 across ${rows.length} questions`)
} finally {
  await server.close()
}

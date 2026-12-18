import { readFile, writeFile } from 'node:fs/promises'
import { OPENAPI_PATH, generateOpenApi } from '../src/openapi'

const check = process.argv.includes('--check')
const generated = await generateOpenApi()

if (check) {
  const committed = await readFile(OPENAPI_PATH, 'utf8').catch(() => '')
  if (committed !== generated) {
    console.error(
      `OpenAPI drift: ${OPENAPI_PATH} is out of date. Run \`npm run openapi:generate\` and commit the result.`,
    )
    process.exit(1)
  }
  console.log('OpenAPI contract is up to date.')
} else {
  await writeFile(OPENAPI_PATH, generated)
  console.log(`Wrote ${OPENAPI_PATH}`)
}

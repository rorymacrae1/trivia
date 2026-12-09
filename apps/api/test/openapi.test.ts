import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { OPENAPI_PATH, generateOpenApi } from '../src/openapi'

describe('OpenAPI contract', () => {
  it('committed packages/contracts/openapi.json matches the routes (run `npm run openapi:generate`)', async () => {
    expect(await readFile(OPENAPI_PATH, 'utf8')).toBe(await generateOpenApi())
  })

  it('documents platform routes and never the test-only clock', async () => {
    const doc = JSON.parse(await generateOpenApi()) as { paths: Record<string, unknown> }
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(['/healthz', '/readyz']))
    expect(Object.keys(doc.paths).some((p) => p.includes('__test'))).toBe(false)
  })
})

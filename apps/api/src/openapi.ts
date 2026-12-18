import { fileURLToPath } from 'node:url'
import { buildApp } from './app'
import { loadConfig } from './platform/config'

export const OPENAPI_PATH = fileURLToPath(
  new URL('../../../packages/contracts/openapi.json', import.meta.url),
)

/** Deterministic OpenAPI document: test clock off, so test-only routes never leak into the contract. */
export async function generateOpenApi(): Promise<string> {
  const app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), logger: false })
  try {
    await app.ready()
    return `${JSON.stringify(app.swagger(), null, 2)}\n`
  } finally {
    await app.close()
  }
}

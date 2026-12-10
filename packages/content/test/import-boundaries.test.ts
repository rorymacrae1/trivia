import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

// Fitness function for ADR-0008 §1 boundaries, run against the real root eslint.config.js.
const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const RULE = '@typescript-eslint/no-restricted-imports'
const eslint = new ESLint({ cwd: ROOT })

async function restrictedImports(code: string, filePath: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath })
  return result?.messages.filter((m) => m.ruleId === RULE).length ?? -1
}

describe('import boundaries (ADR-0008 §1)', () => {
  it('fixture: apps/web importing packages/content fails lint', async () => {
    const fixture = 'apps/web/src/screens/__lint-fixtures__/importsContent.ts'
    // The fixture folder is globally ignored so `npm run lint` stays green; lint it explicitly.
    const [result] = await new ESLint({ cwd: ROOT, ignore: false }).lintFiles([fixture])
    expect(result?.messages.map((m) => m.ruleId)).toContain(RULE)
  })

  it.each([
    ['apps/web/src/screens/X.tsx', `import { seedQuestions } from '@t10/content'`],
    ['apps/web/src/components/X.tsx', `import seed from '../../../../packages/content/src/questions.seed.json'`],
    ['apps/web/src/hooks/useX.ts', `import { buildApp } from '@t10/api/src/app'`],
    ['apps/web/src/data/x.ts', `import { buildApp } from '@t10/api'`],
    ['apps/api/src/platform/x.ts', `import { categories } from '@t10/content'`],
    ['apps/api/src/x.ts', `import { createRoot } from 'react-dom/client'`],
    ['apps/api/src/modules/play/x.ts', `import { repo } from '../content/repo'`],
    ['apps/api/src/modules/play/x.ts', `import { x } from '../content/internal/deep'`],
    ['packages/domain/src/x.ts', `import { HealthResponse } from '@t10/contracts'`],
    ['packages/domain/src/x.ts', `import pg from 'pg'`],
    ['packages/contracts/src/x.ts', `import { categories } from '@t10/content'`],
  ])('%s: rejects %s', async (filePath, code) => {
    expect(await restrictedImports(code, filePath)).toBeGreaterThan(0)
  })

  it.each([
    ['apps/web/src/screens/X.tsx', `import { scoreRound } from '@t10/domain'`],
    ['apps/web/src/data/x.ts', `import { categories } from '@t10/content'`],
    ['apps/api/src/platform/x.ts', `import { HealthResponse } from '@t10/contracts'`],
    ['apps/api/src/modules/play/x.ts', `import { content } from '../content/index'`],
    ['apps/api/src/modules/play/x.ts', `import { content } from '../content/index.ts'`],
    ['apps/api/src/modules/play/x.ts', `import { content } from '../content'`],
    ['apps/api/src/modules/play/x.ts', `import type { Db } from '../../platform/db'`],
    ['packages/domain/src/x.ts', `import { z } from 'zod'`],
  ])('%s: allows %s', async (filePath, code) => {
    expect(await restrictedImports(code, filePath)).toBe(0)
  })
})

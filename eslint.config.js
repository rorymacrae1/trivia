import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const WEB = 'apps/web/src'
const API = 'apps/api/src'

// Boundaries: docs/plan.md layering and ADR-0008 §1. Flat config replaces (not merges) a rule's
// options per file, so each group lists every pattern that applies to its files.
const restrict = (files, patterns, ignores = []) => ({
  files,
  ignores,
  rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns }] },
})
const ban = (group, message) => ({ group, message })

const noApps = ban(
  ['@t10/web', '@t10/web/*', '@t10/api', '@t10/api/*', '**/apps/**'],
  'packages never import apps.',
)
const noContentInWeb = ban(
  ['@t10/content', '@t10/content/*', '**/packages/content/**'],
  'apps/web imports packages/content only in src/data and src/mocks (the local data seam). Answers must not ship in the API-mode bundle (ADR-0008 §1, ADR-0010).',
)
const noApiInWeb = ban(
  ['@t10/api', '@t10/api/*', '**/apps/api/**'],
  'apps/web never imports apps/api.',
)
const webBase = [noContentInWeb, noApiInWeb]
const apiBase = [
  ban(
    ['@t10/web', '@t10/web/*', '**/apps/web/**', 'react', 'react-dom', 'react-router'],
    'apps/api never imports the SPA.',
  ),
  ban(
    ['@t10/content', '@t10/content/*', '**/packages/content/**'],
    'apps/api imports packages/content only from import scripts (ADR-0008 §1).',
  ),
]

export default defineConfig([
  globalIgnores([
    '**/dist',
    '**/dist-api',
    // Browser assets of the local review app (plain JS served as-is), not TypeScript.
    'packages/content/review/public/**',
    '**/node_modules',
    'playwright-report',
    'test-results',
    'docs',
    '**/__lint-fixtures__',
  ]),
  {
    files: [`${WEB}/**/*.{ts,tsx}`],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      jsxA11y.flatConfigs.recommended,
    ],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['packages/*/src/**/*.ts', 'packages/*/test/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    files: ['packages/*/test/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: [
      '**/*.config.{ts,js}',
      'apps/web/middleware{,.test}.ts',
      'scripts/**/*.{js,mjs,ts}',
      'packages/*/scripts/**/*.{js,mjs,ts}',
      'e2e/**/*.ts',
    ],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['apps/api/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
  },

  // packages/domain -> zod only.
  restrict(
    ['packages/domain/src/**'],
    [
      { regex: '^(?!zod$|\\.)', message: 'packages/domain imports only zod and its own files.' },
      ban(
        ['**/components/**', '**/screens/**', '**/hooks/**', '**/data/**', '**/storage/**'],
        'domain is pure TypeScript and imports nothing from the UI, data or storage layers.',
      ),
      noApps,
    ],
  ),
  // packages/contracts -> zod, domain (types only).
  restrict(
    ['packages/contracts/src/**'],
    [
      {
        regex: '^(?!zod$|@t10/domain(/|$)|\\.)',
        message: 'packages/contracts imports only zod and @t10/domain types.',
      },
      {
        ...ban(['@t10/domain', '@t10/domain/*'], 'contracts import domain types only.'),
        allowTypeImports: true,
      },
      noApps,
    ],
  ),
  // packages/content -> domain.
  restrict(
    ['packages/content/src/**', 'packages/content/test/**', 'packages/content/pipeline/**', 'packages/content/review/**', 'packages/content/scripts/*.ts'],
    [
      ban(
        ['@t10/contracts', '@t10/contracts/*', 'react', 'react-dom'],
        'packages/content imports only domain.',
      ),
      noApps,
    ],
  ),

  // apps/web: plan.md layering, plus no content outside the local data seam.
  restrict([`${WEB}/**`], webBase, [
    `${WEB}/data/**`,
    `${WEB}/mocks/**`,
    `${WEB}/test/**`,
    `${WEB}/hooks/**`,
    `${WEB}/components/**`,
    `${WEB}/screens/**`,
  ]),
  restrict([`${WEB}/data/**`, `${WEB}/mocks/**`, `${WEB}/test/**`], [noApiInWeb]),
  restrict(
    [`${WEB}/hooks/**`],
    [
      ban(['**/screens/**', '**/components/**', '**/app/**'], 'hooks must not import UI layers.'),
      ...webBase,
    ],
  ),
  restrict(
    [`${WEB}/components/**`],
    [ban(['**/screens/**', '**/app/**'], 'components must not import screens or app.'), ...webBase],
  ),
  restrict(
    [`${WEB}/screens/**`],
    [ban(['**/storage/**'], 'screens use repositories, never storage directly.'), ...webBase],
  ),

  // apps/api: domain + contracts; modules talk only through each other's index.ts (ADR-0008 §2).
  restrict([`${API}/**`], apiBase, [`${API}/modules/**`, `${API}/platform/**`]),
  restrict(
    [`${API}/platform/**`],
    [ban(['**/modules/**'], 'platform must not depend on modules.'), ...apiBase],
  ),
  restrict(
    [`${API}/modules/**`],
    [
      {
        regex: '^\\.\\./(?!\\.\\./)[^/]+/(?!index(\\.ts)?$)',
        message: 'modules import other modules only via their index.ts (../../platform/* is fine).',
      },
      ...apiBase,
    ],
  ),
])

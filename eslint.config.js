import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const ui = ['react', 'react-dom', 'react-router', 'react-router/*']

// Layering from docs/plan.md: screens -> components/hooks/app; hooks -> domain/data; domain -> nothing.
const layer = (files, patterns, message) => ({
  files,
  rules: {
    'no-restricted-imports': ['error', { patterns: [{ group: patterns, message }] }],
  },
})

export default defineConfig([
  globalIgnores(['dist', 'node_modules', 'playwright-report', 'test-results', 'docs']),
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      jsxA11y.flatConfigs.recommended,
    ],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.config.{ts,js}', 'scripts/**/*.{js,mjs,ts}', 'e2e/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  layer(
    ['src/domain/**'],
    [
      ...ui,
      '**/components/**',
      '**/screens/**',
      '**/hooks/**',
      '**/app/**',
      '**/data/**',
      '**/storage/**',
    ],
    'domain is pure TypeScript and imports nothing from the UI, data or storage layers.',
  ),
  layer(
    ['src/hooks/**'],
    ['**/screens/**', '**/components/**', '**/app/**'],
    'hooks must not import UI layers.',
  ),
  layer(
    ['src/components/**'],
    ['**/screens/**', '**/app/**'],
    'components must not import screens or app.',
  ),
  layer(['src/screens/**'], ['**/storage/**'], 'screens use repositories, never storage directly.'),
])

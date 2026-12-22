/// <reference types="vitest/config" />
// Types only: a production build (Vercel) must load this file without the root devDependency vitest installed.
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const CONTENT_STUB = '\0t10-content-stub'

/**
 * API builds must not ship questions or answers (ADR-0010 §8). The local side is tree-shaken, but Rollup still
 * emits chunks for its dynamic imports, which would be downloadable. So `@t10/content` resolves to empty values
 * here; `npm run check:api-bundle` proves no answer text is left in the output.
 */
function noContentInApiBuild(api: boolean): Plugin {
  return {
    name: 't10-no-content-in-api-build',
    enforce: 'pre',
    resolveId(id) {
      return api && (id === '@t10/content' || id.startsWith('@t10/content/')) ? CONTENT_STUB : null
    },
    // The local data chunks are still written, though nothing references them once the local side is shaken
    // out. Drop them, and fail the build if something does still load them.
    generateBundle(_options, bundle) {
      if (!api) return
      const orphans = Object.values(bundle).filter(
        (c) =>
          c.type === 'chunk' &&
          /\/src\/data\/(seedQuestions|dailySchedule)\.ts$/.test(c.facadeModuleId ?? ''),
      )
      for (const orphan of orphans) {
        // Rolldown keeps shaken-out dynamic imports in chunk metadata, so look at the code itself.
        const name = orphan.fileName.split('/').pop() ?? orphan.fileName
        const user = Object.values(bundle).find(
          (c) => c !== orphan && c.type === 'chunk' && c.code.includes(name),
        )
        if (user)
          this.error(`${user.fileName} loads local data (${orphan.fileName}) in an API build`)
        delete bundle[orphan.fileName]
      }
    },
    load(id) {
      if (id !== CONTENT_STUB) return null
      return [
        'export const seedQuestions = []',
        'export const seedErrors = []',
        'export const SEED_DAILY_STATUSES = []',
        'export const dailySchedule = []',
        'export const categories = []',
        "export const DIFFICULTIES = ['easy', 'medium', 'hard']",
      ].join('\n')
    },
  }
}

// API mode is same-origin (ADR-0008, ADR-0009 §2: first-party cookie): the dev and preview servers proxy /api to
// the API on its matching port (5318 dev, 4318 e2e). Unused in local mode.
const apiProxy = (port: number) => ({
  '/api': { target: `http://127.0.0.1:${port}`, changeOrigin: false },
})

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    noContentInApiBuild(
      (process.env.VITE_DATA_SOURCE ?? loadEnv(mode, process.cwd()).VITE_DATA_SOURCE) === 'api',
    ),
  ],
  // Vercel sets VERCEL=1 while building. Elsewhere (local, CI, e2e) the analytics script doesn't exist, so the
  // component is left out and tree-shaken (ADR-0021).
  define: {
    ANALYTICS: JSON.stringify(process.env.VERCEL === '1'),
    RELEASE: JSON.stringify({
      commit: process.env.VERCEL_GIT_COMMIT_SHA ?? 'local',
      environment: process.env.VITE_DEPLOY_ENV ?? process.env.VERCEL_ENV ?? 'local',
    }),
  },
  server: { port: 5317, strictPort: true, proxy: apiProxy(5318) },
  preview: { port: 4317, strictPort: true, proxy: apiProxy(4318) },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
}))

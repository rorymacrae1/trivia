/// <reference types="vitest/config" />
// Types only: a production build (Vercel) must load this file without the root devDependency vitest installed.
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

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

/** The part of the worker's global scope used below; this file is type-checked for Node. */
declare const caches: {
  match(url: string, options: { ignoreSearch: boolean }): Promise<Response | undefined>
}

/**
 * Answers a page load: the network, or the stored page when there is no answer within 4 s. Workbox's own strategies
 * go on waiting for a connection that is there but dead. This is copied into `sw.js` as text, so it can use nothing
 * from this file. The stored page's address carries a revision, hence `ignoreSearch`.
 */
async function pageOrStoredPage({ request }: { request: Request }): Promise<Response> {
  const network = fetch(request)
  const stored = async () => {
    const page = await caches.match('/index.html', { ignoreSearch: true })
    return page ?? network
  }
  const late = new Promise<void>((resolve) => setTimeout(resolve, 4000)).then(stored)
  return Promise.race([network.catch(stored), late])
}

/**
 * The service worker, `sw.js` (ADR-0013 §1): the app's own files only, so it opens without a connection. Questions,
 * answers and everything under /api are never stored. `src/lib/appUpdate.ts` registers it; the manifest is a file
 * in `public/`.
 */
const serviceWorker = () =>
  VitePWA({
    registerType: 'prompt',
    injectRegister: false,
    manifest: false,
    includeManifestIcons: false,
    workbox: {
      globPatterns: ['index.html', 'favicon.svg', 'assets/*.{js,css,woff2}'],
      // The local build's questions and schedule, and the error reporter, which is useless offline.
      globIgnores: ['assets/seedQuestions-*', 'assets/dailySchedule-*', 'assets/sentry-*'],
      // The Daily reminder's push handlers (ADR-0028).
      importScripts: ['push-sw.js'],
      cleanupOutdatedCaches: true,
      inlineWorkboxRuntime: true,
      sourcemap: false,
      // Pages: the network first, so a visit gets the latest version; the stored page when there is no answer.
      navigateFallback: null,
      runtimeCaching: [
        {
          // Not the API: signing in with Google, Facebook or Apple comes back through a page address under /api.
          urlPattern: ({ request, url, sameOrigin }) =>
            sameOrigin &&
            request.mode === 'navigate' &&
            !/^\/(api|ingest|_vercel)\//.test(url.pathname),
          handler: pageOrStoredPage,
        },
      ],
    },
  })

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
    serviceWorker(),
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
    include: ['src/**/*.test.{ts,tsx}', 'middleware.test.ts'],
  },
}))

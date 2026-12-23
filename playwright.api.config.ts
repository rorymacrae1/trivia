import { defineConfig, devices } from '@playwright/test'

/**
 * e2e in API mode (plan M5f): the SPA built with VITE_DATA_SOURCE=api on 4317, proxying /api to the API on 4318,
 * on a fresh `t10_e2e` database in the local Postgres (`npm run db:up`, port 5319). One worker: the server's test
 * clock is shared by every test.
 */
export default defineConfig({
  testDir: 'e2e/api',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  // `page.route` can't see what a service worker answers. pwa.spec.ts turns workers on.
  use: { baseURL: 'http://localhost:4317', serviceWorkers: 'block' },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: [
    {
      command: 'npm run e2e:server -w @t10/api',
      url: 'http://127.0.0.1:4318/readyz',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command:
        'VITE_DATA_SOURCE=api npm run build -w @t10/web -- --outDir dist-api && npm run preview -w @t10/web -- --outDir dist-api',
      url: 'http://localhost:4317',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})

import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // API mode has its own config and servers: playwright.api.config.ts (`npm run e2e:api`).
  testIgnore: ['api/**'],
  fullyParallel: true,
  reporter: 'list',
  // Reduced motion skips the pre-round countdown so tests start rounds at once; countdown.spec.ts turns motion on.
  // `page.route` can't see what a service worker answers. pwa.spec.ts turns workers on.
  use: { baseURL: 'http://localhost:4317', serviceWorkers: 'block', reducedMotion: 'reduce' },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: 'npm run preview -w @t10/web',
    url: 'http://localhost:4317',
    reuseExistingServer: false,
  },
})

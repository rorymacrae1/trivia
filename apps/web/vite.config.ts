import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// API mode is same-origin (ADR-0008, ADR-0009 §2: first-party cookie): the dev and preview servers proxy /api to
// the API on its matching port (5318 dev, 4318 e2e). Unused in local mode.
const apiProxy = (port: number) => ({
  '/api': { target: `http://127.0.0.1:${port}`, changeOrigin: false },
})

export default defineConfig({
  plugins: [react()],
  server: { port: 5317, strictPort: true, proxy: apiProxy(5318) },
  preview: { port: 4317, strictPort: true, proxy: apiProxy(4318) },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
